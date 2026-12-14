import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Integration tests for the Obsidian boundary (vault reads/writes and the
 * OS-level reveal) running the real gateway against a temporary directory and
 * a stubbed `obsidian` module. A call to an API Obsidian does not have — the
 * old `Shell.revealInFileExplorer` — fails here instead of in the user's vault.
 */

const state = vi.hoisted(() => ({ shellCalls: [] as string[], openPathCalls: [] as string[], shellThrows: false, pickedFolder: '', dialogCanceled: false }));

vi.mock('obsidian', () => {
	class TFile {
		stat: { mtime: number; ctime: number; size: number };
		constructor(public path: string, stat: { mtime: number; ctime: number; size: number }) {
			this.stat = stat;
		}
		get name(): string {
			return this.path.split('/').pop() ?? this.path;
		}
		get basename(): string {
			return this.name.replace(/\.[^.]+$/, '');
		}
	}
	class TFolder {
		constructor(public path: string) {}
	}
	class FileSystemAdapter {
		constructor(private readonly basePath: string) {}
		getBasePath(): string {
			return this.basePath;
		}
	}
	return {
		TFile,
		TFolder,
		FileSystemAdapter,
		Platform: { isMobile: false, isDesktop: true },
		normalizePath: (value: string) => value.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''),
	};
});

vi.mock('electron', () => ({
	shell: {
		showItemInFolder: (target: string) => {
			if (state.shellThrows) throw new Error("Cannot find module 'electron'");
			state.shellCalls.push(target);
		},
		openPath: async (target: string) => {
			state.openPathCalls.push(target);
			return '';
		},
	},
	dialog: {
		showOpenDialog: async () => (state.dialogCanceled
			? { canceled: true, filePaths: [] }
			: { canceled: false, filePaths: [state.pickedFolder] }),
	},
}));

// Obsidian's renderer is an Electron window with CommonJS require available;
// mirror that so the gateway's loader lookup is exercised the way Obsidian runs it.
type PluginHost = { window?: { require?: (id: string) => unknown } };
const host = globalThis as unknown as PluginHost;
if (!host.window) host.window = {};
if (typeof host.window.require !== 'function') {
	host.window.require = (id: string) => {
		if (id === 'electron') {
			if (state.shellThrows) throw new Error("Cannot find module 'electron'");
			return {
				shell: {
					showItemInFolder: (target: string) => state.shellCalls.push(target),
					openPath: async (target: string) => { state.openPathCalls.push(target); return ''; },
				},
				dialog: {
					showOpenDialog: async () => (state.dialogCanceled
						? { canceled: true, filePaths: [] }
						: { canceled: false, filePaths: [state.pickedFolder] }),
				},
			};
		}
		throw new Error('Unexpected require: ' + id);
	};
}

import { TFile, FileSystemAdapter } from 'obsidian';

const makeFile = (relative: string, stat: { mtime: number; ctime: number; size: number }): TFile =>
	new (TFile as unknown as new (path: string, stat: unknown) => TFile)(relative, stat);
const makeAdapter = (base: string): FileSystemAdapter =>
	new (FileSystemAdapter as unknown as new (basePath: string) => FileSystemAdapter)(base);
import { ObsidianVaultGateway } from '../src/obsidian/vaultGateway';
import { DEFAULT_SETTINGS } from '../src/core/types';
import { resolveOutputSettings } from '../src/core/outputTarget';
import { runExports } from '../src/features/exportOrchestrator';

let vaultDir: string;

function has(relative: string): boolean {
	return fs.existsSync(path.join(vaultDir, relative));
}

function write(relative: string, content: string): void {
	const full = path.join(vaultDir, relative);
	fs.mkdirSync(path.dirname(full), { recursive: true });
	fs.writeFileSync(full, content, 'utf8');
}

function makeApp() {
	const files = new Map<string, TFile>();
	const folders = new Set<string>(['']);
	const scan = (): void => {
		files.clear();
		folders.clear();
		folders.add('');
		const walk = (dir: string): void => {
			for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
				const full = path.join(dir, entry.name);
				const relative = path.relative(vaultDir, full).split(path.sep).join('/');
				if (entry.isDirectory()) {
					folders.add(relative);
					walk(full);
				} else {
					const stat = fs.statSync(full);
					files.set(relative, makeFile(relative, { mtime: stat.mtimeMs, ctime: stat.birthtimeMs, size: stat.size }));
				}
			}
		};
		walk(vaultDir);
	};
	scan();
	const vault = {
		adapter: makeAdapter(vaultDir),
		getName: () => path.basename(vaultDir),
		getFiles: () => [...files.values()],
		getMarkdownFiles: () => [...files.values()].filter((f) => f.path.toLowerCase().endsWith('.md')),
		getAllFolders: (includeRoot = false) => [...folders].filter((p) => includeRoot || p !== '').map((p) => ({ path: p })),
		getAbstractFileByPath: (p: string) => files.get(p) ?? (folders.has(p) ? { path: p } : null),
		read: async (file: TFile) => fs.readFileSync(path.join(vaultDir, file.path), 'utf8'),
		create: async (p: string, content: string) => {
			write(p, content);
			scan();
			return files.get(p);
		},
		modify: async (file: TFile, content: string) => {
			write(file.path, content);
			scan();
		},
		createBinary: async (p: string, data: Uint8Array) => {
			const full = path.join(vaultDir, p);
			fs.mkdirSync(path.dirname(full), { recursive: true });
			fs.writeFileSync(full, Buffer.from(data));
			scan();
			return files.get(p);
		},
		modifyBinary: async (file: TFile, data: Uint8Array) => {
			fs.writeFileSync(path.join(vaultDir, file.path), Buffer.from(data));
			scan();
		},
		createFolder: async (p: string) => {
			fs.mkdirSync(path.join(vaultDir, p), { recursive: true });
			folders.add(p);
			return { path: p };
		},
	};
	return { vault, metadataCache: { getFileCache: () => null } };
}

function gatewayWith(app: { vault: unknown; metadataCache: unknown }): ObsidianVaultGateway {
	return new ObsidianVaultGateway(app as never);
}

beforeEach(() => {
	vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 've-gateway-'));
	state.shellCalls.length = 0;
	state.openPathCalls.length = 0;
	state.shellThrows = false;
	state.pickedFolder = '';
	state.dialogCanceled = false;
});
afterEach(() => {
	fs.rmSync(vaultDir, { recursive: true, force: true });
});

describe('ObsidianVaultGateway', () => {
	it('loads matching markdown files and reports unreadable ones', async () => {
		write('a.md', '# A');
		write('locked.md', '# Locked');
		write('.trash/gone.md', '# trashed');
		const app = makeApp();
		const gateway = gatewayWith(app);
		app.vault.read = async (file: TFile) => {
			if (file.path === 'locked.md') throw new Error('EACCES');
			return fs.readFileSync(path.join(vaultDir, file.path), 'utf8');
		};
		const skipped: string[] = [];
		const files = await gateway.loadVaultFiles(DEFAULT_SETTINGS, undefined, undefined, (p, message) => {
			skipped.push(p + ': ' + message);
		});
		expect(files.map((f) => f.path)).toEqual(['a.md']);
		expect(files[0]?.name).toBe('a.md');
		expect(skipped).toEqual(['locked.md: EACCES']);
	});

	it('excludes the configured output paths from the next export', async () => {
		write('Notes/Keep.md', '# Keep');
		write('Vault export.md', 'previous export');
		const gateway = gatewayWith(makeApp());
		const files = await gateway.loadVaultFiles(DEFAULT_SETTINGS);
		expect(files.map((f) => f.path)).toEqual(['Notes/Keep.md']);
	});

	it('reports the vault base path and maps it back from an external output folder', () => {
		const gateway = gatewayWith(makeApp());
		expect(gateway.getVaultBasePath()).toBe(vaultDir);
	});

	it('protects external outputs that are written back inside the vault', async () => {
		write('Notes/Keep.md', '# Keep');
		const outputs = path.join(vaultDir, 'Exports');
		fs.mkdirSync(outputs, { recursive: true });
		fs.writeFileSync(path.join(outputs, 'Vault export.md'), 'previous external export', 'utf8');
		const gateway = gatewayWith(makeApp());
		const files = await gateway.loadVaultFiles(resolveOutputSettings({
			...DEFAULT_SETTINGS,
			useExternalOutputFolder: true,
			externalOutputFolder: outputs,
		}));
		expect(files.map((f) => f.path)).toEqual(['Notes/Keep.md']);
	});

	it('excludes previous blank-root split outputs with resolved settings (VE-002)', async () => {
		write('Notes/Keep.md', '# Keep');
		write('Exports/Notes/A.md', 'previous split export');
		const gateway = gatewayWith(makeApp());
		const files = await gateway.loadVaultFiles(resolveOutputSettings({
			...DEFAULT_SETTINGS, useExternalOutputFolder: true,
			externalOutputFolder: path.join(vaultDir, 'Exports'), splitOutputFolder: '',
		}));
		expect(files.map((f) => f.path)).toEqual(['Notes/Keep.md']);
	});

	it('keeps the Markdown count constant across reindexed split runs (VE-002)', async () => {
		write('Notes/A.md', '---\nstatus: keep-me\n---\nBody %%secret%%');
		const settings = {
			...DEFAULT_SETTINGS, useExternalOutputFolder: true,
			externalOutputFolder: path.join(vaultDir, 'Exports'), splitOutputFolder: '',
			splitMode: 'individual-files' as const,
		};
		const first = await runExports(gatewayWith(makeApp()), settings, ['split'], () => {});
		const countAfterFirst = makeApp().vault.getFiles().filter((f) => f.path.endsWith('.md')).length;
		const second = await runExports(gatewayWith(makeApp()), settings, ['split'], () => {});
		expect(countAfterFirst).toBe(2);
		expect(makeApp().vault.getFiles().filter((f) => f.path.endsWith('.md'))).toHaveLength(countAfterFirst);
		expect(first.written.map((f) => f.path)).toEqual(second.written.map((f) => f.path));
		expect(has('Exports/Exports')).toBe(false);
		expect(fs.readFileSync(path.join(vaultDir, 'Notes/A.md'), 'utf8')).toContain('%%secret%%');
	});

	it('compares NFC settings with real NFD files without renaming them (VE-006)', async () => {
		const nfd = 'Notes/Cafe\u0301/Keep.md';
		write(nfd, 'body');
		const gateway = gatewayWith(makeApp());
		const files = await gateway.loadVaultFiles({ ...DEFAULT_SETTINGS, scopeRoot: 'Notes/Café' });
		expect(files.map((f) => f.path)).toEqual([nfd]);
		expect(await gateway.loadVaultFiles({ ...DEFAULT_SETTINGS, excludedFolders: ['Notes/Café'] })).toEqual([]);
		expect(has(nfd)).toBe(true);
	});

	it('writes absolute external outputs outside the vault', async () => {
		const gateway = gatewayWith(makeApp());
		const external = fs.mkdtempSync(path.join(os.tmpdir(), 've-external-'));
		try {
			const target = path.join(external, 'nested', 'Vault export.md');
			await gateway.writeFile(target, 'outside');
			expect(fs.readFileSync(target, 'utf8')).toBe('outside');
			expect(has('nested/Vault export.md')).toBe(false);
		} finally {
			fs.rmSync(external, { recursive: true, force: true });
		}
	});

	it('returns the folder chosen in the native picker and null on cancel', async () => {
		const gateway = gatewayWith(makeApp());
		const external = fs.mkdtempSync(path.join(os.tmpdir(), 've-pick-'));
		try {
			state.pickedFolder = external;
			expect(await gateway.pickOutputFolder()).toBe(external);
			state.dialogCanceled = true;
			expect(await gateway.pickOutputFolder()).toBeNull();
		} finally {
			fs.rmSync(external, { recursive: true, force: true });
		}
	});

	it('opens a folder in the OS file manager', async () => {
		const gateway = gatewayWith(makeApp());
		expect(await gateway.openOutputFolder(vaultDir)).toBe(true);
		expect(state.openPathCalls).toEqual([vaultDir]);
	});

	it('writes text and binary outputs, creating parent folders and updating existing files', async () => {
		const gateway = gatewayWith(makeApp());
		await gateway.writeFile('Out/nested/report.md', 'hello');
		await gateway.writeBinary('Out/nested/bundle.zip', new Uint8Array([1, 2, 3]));
		await gateway.writeFile('Out/nested/report.md', 'updated');
		expect(fs.readFileSync(path.join(vaultDir, 'Out/nested/report.md'), 'utf8')).toBe('updated');
		expect([...fs.readFileSync(path.join(vaultDir, 'Out/nested/bundle.zip'))]).toEqual([1, 2, 3]);
	});

	it('passes a whole ArrayBuffer directly to the vault API (VE-013)', async () => {
		const app = makeApp();
		const spy = vi.spyOn(app.vault, 'createBinary');
		const data = new Uint8Array([1, 2, 3]);
		await gatewayWith(app).writeBinary('out/whole.zip', data);
		expect(spy.mock.calls[0]?.[1]).toBe(data.buffer);
		expect([...fs.readFileSync(path.join(vaultDir, 'out/whole.zip'))]).toEqual([1, 2, 3]);
	});

	it('copies only the selected bytes for subviews and SharedArrayBuffers (VE-013)', async () => {
		const app = makeApp();
		const spy = vi.spyOn(app.vault, 'createBinary');
		const parent = new Uint8Array([9, 1, 2, 9]);
		await gatewayWith(app).writeBinary('out/view.zip', parent.subarray(1, 3));
		expect(spy.mock.calls[0]?.[1]).not.toBe(parent.buffer);
		expect([...fs.readFileSync(path.join(vaultDir, 'out/view.zip'))]).toEqual([1, 2]);
		const shared = new Uint8Array(new SharedArrayBuffer(3));
		shared.set([3, 4, 5]);
		await gatewayWith(app).writeBinary('out/shared.zip', shared);
		expect(spy.mock.calls[1]?.[1]).toBeInstanceOf(ArrayBuffer);
		expect(spy.mock.calls[1]?.[1]).not.toBe(shared.buffer);
		expect([...fs.readFileSync(path.join(vaultDir, 'out/shared.zip'))]).toEqual([3, 4, 5]);
	});

	it('rejects vault-escaping output paths', async () => {
		const gateway = gatewayWith(makeApp());
		await expect(gateway.writeFile('../outside.md', 'x')).rejects.toThrow(/\.\./);
	});

	it('reveals vault outputs through Electron', async () => {
		write('Vault export.md', '# export');
		const gateway = gatewayWith(makeApp());
		expect(gateway.revealInFileManager('Vault export.md')).toBe(true);
		expect(state.shellCalls).toEqual([path.join(vaultDir, 'Vault export.md')]);
	});

	it('returns false instead of throwing when the shell API is unavailable', async () => {
		write('Vault export.md', '# export');
		const gateway = gatewayWith(makeApp());
		state.shellThrows = true;
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		expect(gateway.revealInFileManager('Vault export.md')).toBe(false);
		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	});

	it('filters attachments out of getVaultFilesInfo and respects includeCanvas', () => {
		write('Notes/Alpha.md', '# Alpha');
		write('Boards/Map.canvas', '{"nodes":[]}');
		write('Assets/pic.png', 'binary');
		const app = makeApp();
		const getFilesSpy = vi.spyOn(app.vault, 'getFiles');
		const getMdSpy = vi.spyOn(app.vault, 'getMarkdownFiles');
		const gateway = gatewayWith(app);

		const mdOnly = gateway.getVaultFilesInfo(false);
		expect(mdOnly.map((f) => f.path)).toEqual(['Notes/Alpha.md']);
		expect(getMdSpy).toHaveBeenCalledTimes(1);
		expect(getFilesSpy).not.toHaveBeenCalled();

		const withCanvas = gateway.getVaultFilesInfo(true);
		expect(withCanvas.map((f) => f.path).sort()).toEqual(['Boards/Map.canvas', 'Notes/Alpha.md']);
		expect(getFilesSpy).toHaveBeenCalledTimes(1);
	});

	it('uses getMarkdownFiles in loadVaultFiles when includeCanvas is disabled and sorts deterministically', async () => {
		write('b.md', '# B');
		write('a.md', '# A');
		write('board.canvas', '{"nodes":[]}');
		write('image.png', 'png');
		const app = makeApp();
		const getFilesSpy = vi.spyOn(app.vault, 'getFiles');
		const getMdSpy = vi.spyOn(app.vault, 'getMarkdownFiles');
		const gateway = gatewayWith(app);

		const files = await gateway.loadVaultFiles({ ...DEFAULT_SETTINGS, includeCanvas: false });
		expect(files.map((f) => f.path)).toEqual(['a.md', 'b.md']);
		expect(getMdSpy).toHaveBeenCalledTimes(1);
		expect(getFilesSpy).not.toHaveBeenCalled();
	});

	it('writes root-level vault files without creating parent folders', async () => {
		const app = makeApp();
		const createFolderSpy = vi.spyOn(app.vault, 'createFolder');
		const gateway = gatewayWith(app);
		await gateway.writeFile('root-export.md', '# Root');
		expect(fs.readFileSync(path.join(vaultDir, 'root-export.md'), 'utf8')).toBe('# Root');
		expect(createFolderSpy).not.toHaveBeenCalled();
	});
});
