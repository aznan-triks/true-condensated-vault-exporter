/**
 * Obsidian Vault Gateway abstraction.
 * Wraps Obsidian Vault operations for reading notes and writing outputs.
 * This is the ONLY layer that touches the Obsidian API and node builtins.
 */

import { App, FileSystemAdapter, TFile, normalizePath, Platform } from 'obsidian';
import { ExportGateway, ExporterSettings, VaultFile } from '../core/types';
import { compileFilter, isFileIncluded, isTagScopeMatch, reservedOutputPaths } from '../core/filter';
import { openExternalUrl, openFolder, pickFolder, resolveElectronShell, runDetachedCommand } from './electronBridge';
import * as fs from 'fs';
import * as path from 'path';

const READ_CONCURRENCY = 8;
const PATH_COLLATOR = new Intl.Collator();

function normalizeVaultTarget(targetPath: string): string {
	const raw = targetPath.replace(/\\/g, '/');
	if (raw.split('/').includes('..')) {
		throw new Error('Vault-relative output paths cannot contain ".." segments.');
	}
	const normalized = normalizePath(raw);
	if (!normalized) throw new Error('Output path cannot be empty.');
	return normalized;
}

export class ObsidianVaultGateway implements ExportGateway {
	constructor(private readonly app: App) {}

	/**
	 * Scans and reads all matching markdown and canvas files in the vault.
	 * Reads are batched for throughput; individual read failures are
	 * skipped (and reported to the console) instead of aborting the run.
	 */
	async loadVaultFiles(
		settings: ExporterSettings,
		signal?: AbortSignal,
		onProgress?: (current: number, total: number, currentFile?: string) => void,
		onSkipped?: (path: string, message: string) => void
	): Promise<VaultFile[]> {
		const reserved = reservedOutputPaths(settings, { vaultBasePath: this.getVaultBasePath(), alreadyResolved: true });
		const tag = settings.scopeTag?.replace(/^#+/, '').trim().toLowerCase();
		const compiled = compileFilter({
			scopeRoot: settings.scopeRoot,
			excludedFolders: settings.excludedFolders,
			excludedFiles: settings.excludedFiles,
			excludedPrefixes: settings.excludedPrefixes,
			includeCanvas: settings.includeCanvas,
			reservedPaths: reserved,
			onlyPath: settings.onlyFile,
		});

		const sourceFiles = settings.includeCanvas
			? this.app.vault.getFiles()
			: this.app.vault.getMarkdownFiles();
		const candidates = sourceFiles.filter((file) => {
			if (!isFileIncluded(file.path, compiled)) {
				return false;
			}
			return !tag || isTagScopeMatch(file.path, this.fileTags(file), tag);
		});

		const result: VaultFile[] = [];
		let completed = 0;
		onProgress?.(0, candidates.length);
		for (let i = 0; i < candidates.length; i += READ_CONCURRENCY) {
			if (signal?.aborted) break;
			const batch = candidates.slice(i, i + READ_CONCURRENCY);
			const settled = await Promise.all(batch.map(async (file) => {
				try {
					const content = await this.app.vault.read(file);
					return { file, content };
				} catch (err: unknown) {
					const msg = err instanceof Error ? err.message : String(err);
					console.warn('[vault-exporter] Could not read ' + file.path + ': ' + msg);
					onSkipped?.(file.path, msg);
					return null;
				}
			}));
			for (const item of settled) {
				if (item) {
					result.push({
						path: item.file.path,
						name: item.file.name,
						content: item.content,
						mtime: item.file.stat.mtime,
						ctime: item.file.stat.ctime,
					});
				}
			}
			completed += batch.length;
			onProgress?.(completed, candidates.length, batch[batch.length - 1]?.path);
			if (i + READ_CONCURRENCY < candidates.length && !signal?.aborted) {
				await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
			}
		}

		// Sort by path for determinism
		result.sort((a, b) => PATH_COLLATOR.compare(a.path, b.path));
		return result;
	}

	/** Returns tags from the body and frontmatter cache. */
	private fileTags(file: TFile): string[] {
		const cache = this.app.metadataCache.getFileCache(file);
		if (!cache) return [];
		const bodyTags = (cache.tags ?? []).map((item) => item.tag);
		const fm: unknown = cache.frontmatter?.tags;
		const fmTags = Array.isArray(fm)
			? fm.map((value) => String(value))
			: typeof fm === 'string' ? [fm] : [];
		return [...bodyTags, ...fmTags];
	}

	/**
	 * Returns all relative folder paths in the vault for autocompletion.
	 */
	getAllFolders(): string[] {
		return this.app.vault.getAllFolders(false).map((f) => f.path);
	}

	/**
	 * Returns all relative file paths in the vault for autocompletion.
	 */
	getAllFiles(): string[] {
		return this.app.vault.getFiles().map((f) => f.path);
	}

	private frontmatterKeysCache: { keys: string[]; time: number } | null = null;

	/**
	 * Scans vault metadata cache and returns all unique frontmatter property keys.
	 * Results are briefly cached (5s) to avoid freezing Obsidian during UI operations.
	 */
	getAllFrontmatterKeys(): string[] {
		const now = Date.now();
		if (this.frontmatterKeysCache && now - this.frontmatterKeysCache.time < 5000) {
			return this.frontmatterKeysCache.keys;
		}
		const keys = new Set<string>();
		const files = this.app.vault.getMarkdownFiles();
		for (const file of files) {
			const cache = this.app.metadataCache.getFileCache(file);
			if (cache?.frontmatter) {
				for (const key of Object.keys(cache.frontmatter)) {
					if (key !== 'position') {
						keys.add(key);
					}
				}
			}
		}
		const sorted = Array.from(keys).sort();
		this.frontmatterKeysCache = { keys: sorted, time: now };
		return sorted;
	}

	/**
	 * Light-weight file listing for stats/preview UIs (no content read).
	 * Filters out non-exportable attachments before allocating metadata objects.
	 */
	getVaultFilesInfo(includeCanvas = true): { path: string; size: number }[] {
		if (!includeCanvas) {
			return this.app.vault.getMarkdownFiles().map((f) => ({ path: f.path, size: f.stat.size }));
		}
		const info: { path: string; size: number }[] = [];
		for (const f of this.app.vault.getFiles()) {
			const lower = f.path.toLowerCase();
			if (lower.endsWith('.md') || lower.endsWith('.canvas')) {
				info.push({ path: f.path, size: f.stat.size });
			}
		}
		return info;
	}

	/**
	 * Writes a text file either to vault or to absolute disk path.
	 */
	async writeFile(targetPath: string, content: string): Promise<void> {
		if (path.isAbsolute(targetPath)) {
			await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
			await fs.promises.writeFile(targetPath, content, 'utf8');
			return;
		}

		const norm = normalizeVaultTarget(targetPath);
		await this.writeInVault(norm, async () => {
			const existing = this.app.vault.getAbstractFileByPath(norm);
			if (existing && !(existing instanceof TFile)) {
				throw new Error('Output path is already a folder: ' + norm);
			}
			if (existing instanceof TFile) {
				await this.app.vault.modify(existing, content);
			} else {
				await this.app.vault.create(norm, content);
			}
		});
	}

	/**
	 * Writes binary data (e.g. a ZIP archive) to a vault or absolute path.
	 */
	async writeBinary(targetPath: string, data: Uint8Array): Promise<void> {
		if (path.isAbsolute(targetPath)) {
			await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });
			await fs.promises.writeFile(targetPath, data);
			return;
		}

		let buffer: ArrayBuffer;
		if (data.buffer instanceof ArrayBuffer && data.byteOffset === 0 && data.byteLength === data.buffer.byteLength) {
			buffer = data.buffer;
		} else {
			// Copy subviews/SharedArrayBuffers: Obsidian expects just these bytes.
			buffer = new ArrayBuffer(data.byteLength);
			new Uint8Array(buffer).set(data);
		}

		const norm = normalizeVaultTarget(targetPath);
		await this.writeInVault(norm, async () => {
			const existing = this.app.vault.getAbstractFileByPath(norm);
			if (existing && !(existing instanceof TFile)) {
				throw new Error('Output path is already a folder: ' + norm);
			}
			if (existing instanceof TFile) {
				await this.app.vault.modifyBinary(existing, buffer);
			} else {
				await this.app.vault.createBinary(norm, buffer);
			}
		});
	}

	/** Ensures the parent folder exists (vault-only paths), then runs the write. */
	private async writeInVault(norm: string, write: () => Promise<void>): Promise<void> {
		const lastSlash = norm.lastIndexOf('/');
		if (lastSlash > 0) {
			const parentDir = norm.slice(0, lastSlash);
			const parent = this.app.vault.getAbstractFileByPath(parentDir);
			if (parent instanceof TFile) throw new Error('Output parent is a file: ' + parentDir);
			if (!parent) await this.app.vault.createFolder(parentDir);
		}
		await write();
	}

	/**
	 * Absolute OS path of the vault root, when the vault is a local folder.
	 * Null for remote/mobile adapters.
	 */
	getVaultBasePath(): string | null {
		const adapter = this.app.vault.adapter;
		if (!(adapter instanceof FileSystemAdapter)) return null;
		return adapter.getBasePath();
	}

	/**
	 * OS path for a vault-relative or absolute output, when this platform
	 * can reveal it (desktop only). Returns null otherwise.
	 */
	revealOutput(targetPath: string): string | null {
		if (Platform.isMobile) return null;
		if (path.isAbsolute(targetPath)) {
			return targetPath;
		}
		const basePath = this.getVaultBasePath();
		if (!basePath) return null;
		return path.join(basePath, normalizePath(targetPath));
	}

	/**
	 * Opens the native folder picker for the external export folder.
	 * Returns the selected absolute path, or null on cancel/non-desktop.
	 */
	async pickOutputFolder(defaultPath?: string): Promise<string | null> {
		if (Platform.isMobile) return null;
		return pickFolder(defaultPath && defaultPath.trim() ? defaultPath : this.getVaultBasePath() ?? undefined);
	}

	/** Starts the user's post-export command in the vault folder (desktop only); false otherwise. */
	runPostExportCommand(command: string): boolean {
		if (Platform.isMobile || !command.trim()) return false;
		return runDetachedCommand(command, this.getVaultBasePath() ?? undefined);
	}

	/**
	 * Removes stale exported files inside `directory` that are not in `keptPaths`
	 * and whose lowercase extension is in `allowedExtensions`.
	 * Never deletes directories or files outside `directory`.
	 */
	async cleanStaleOutputs(
		directory: string,
		keptPaths: readonly string[],
		allowedExtensions: readonly string[]
	): Promise<string[]> {
		const trimmed = directory.trim();
		if (!trimmed) return [];
		const allowed = new Set(allowedExtensions.map((ext) => ext.toLowerCase()));
		if (allowed.size === 0) return [];
		const deleted: string[] = [];

		if (path.isAbsolute(trimmed)) {
			const kept = new Set(keptPaths.map((p) => path.resolve(p).toLowerCase()));
			let entries: fs.Dirent[];
			try {
				entries = await fs.promises.readdir(trimmed, { withFileTypes: true });
			} catch {
				return [];
			}
			for (const entry of entries) {
				if (!entry.isFile()) continue;
				const ext = path.extname(entry.name).toLowerCase();
				if (!allowed.has(ext)) continue;
				const full = path.join(trimmed, entry.name);
				if (kept.has(path.resolve(full).toLowerCase())) continue;
				try {
					await fs.promises.unlink(full);
					deleted.push(full);
				} catch (err: unknown) {
					console.warn('[vault-exporter] Could not remove stale output ' + full + ':', err);
				}
			}
			return deleted;
		}

		const normDir = normalizeVaultTarget(trimmed);
		const prefix = normDir + '/';
		const kept = new Set(keptPaths.map((p) => normalizePath(p.replace(/\\/g, '/')).toLowerCase()));
		for (const file of this.app.vault.getFiles()) {
			const normFile = normalizePath(file.path);
			if (!normFile.startsWith(prefix)) continue;
			const rest = normFile.slice(prefix.length);
			if (rest.includes('/')) continue; // direct files only
			const dot = rest.lastIndexOf('.');
			const ext = dot >= 0 ? rest.slice(dot).toLowerCase() : '';
			if (!allowed.has(ext)) continue;
			if (kept.has(normFile.toLowerCase())) continue;
			try {
				await this.app.fileManager.trashFile(file);
				deleted.push(normFile);
			} catch (err: unknown) {
				console.warn('[vault-exporter] Could not remove stale output ' + normFile + ':', err);
			}
		}
		return deleted;
	}

	/** Opens a folder in the OS file manager (desktop only); false otherwise. */
	async openOutputFolder(targetPath: string): Promise<boolean> {
		if (Platform.isMobile) return false;
		return openFolder(targetPath);
	}

	/** Opens an external http(s) URL in the default browser; false otherwise. */
	async openExternalUrl(url: string): Promise<boolean> {
		return openExternalUrl(url);
	}

	/**
	 * Opens/reveals an output in the OS file manager (desktop only).
	 *
	 * Obsidian does not export a reveal helper: the `obsidian` module has no
	 * `Shell` (that name only ever existed as an unverified assumption), so this
	 * uses Electron's shell, which is available in Obsidian's renderer because
	 * the plugin is desktop-only. Missing/blocked APIs degrade to `false`
	 * instead of throwing inside the progress panel's click handler.
	 */
	revealInFileManager(targetPath: string): boolean {
		const osPath = this.revealOutput(targetPath);
		if (!osPath) return false;
		const shell = resolveElectronShell();
		if (typeof shell?.showItemInFolder !== 'function') {
			console.warn('[vault-exporter] Could not reveal ' + osPath + ': no Electron shell available in this runtime.');
			return false;
		}
		try {
			shell.showItemInFolder(osPath);
			return true;
		} catch (error: unknown) {
			console.warn('[vault-exporter] Could not reveal ' + osPath + ':', error);
			return false;
		}
	}
}
