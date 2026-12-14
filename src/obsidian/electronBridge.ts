/**
 * Access to Electron modules from Obsidian's renderer.
 *
 * Obsidian does not expose Electron through its typings; the desktop renderer
 * provides it via `window.require`. Everything here degrades to `null`/`false`
 * instead of throwing, so a blocked or missing API never breaks the UI that
 * called it.
 */

export interface ElectronShell {
	showItemInFolder?: (fullPath: string) => void;
	/** Opens a file or folder with the OS default application; '' means success. */
	openPath?: (fullPath: string) => Promise<string>;
	/** Opens an external http(s) URL in the OS default browser. */
	openExternal?: (url: string) => Promise<void>;
}

export interface ElectronDialogResult {
	canceled?: boolean;
	filePaths?: string[];
}

export interface ElectronDialog {
	showOpenDialog?: (options: {
		title?: string;
		defaultPath?: string;
		properties?: string[];
	}) => Promise<ElectronDialogResult>;
}

export interface ElectronModule {
	shell?: ElectronShell;
	dialog?: ElectronDialog;
}

/** Resolves the Electron namespace, or null when it is unavailable. */
export function resolveElectronModule(): ElectronModule | null {
	try {
		const hostWindow = (globalThis as { window?: { require?: (id: string) => unknown } }).window;
		const loader = typeof hostWindow?.require === 'function'
			? hostWindow.require
			: typeof require === 'function' ? require : null;
		if (!loader) return null;
		const electron = loader('electron') as ElectronModule | null;
		return electron ?? null;
	} catch {
		return null;
	}
}

export function resolveElectronShell(): ElectronShell | null {
	return resolveElectronModule()?.shell ?? null;
}

/**
 * Opens the OS folder picker and returns the selected absolute path, or null
 * when the user cancels or the dialog API is unavailable.
 */
export async function pickFolder(defaultPath?: string): Promise<string | null> {
	const dialog = resolveElectronModule()?.dialog;
	if (typeof dialog?.showOpenDialog !== 'function') {
		console.warn('[vault-exporter] No Electron folder picker is available in this runtime.');
		return null;
	}
	try {
		const result = await dialog.showOpenDialog({
			title: 'Select the export folder',
			properties: ['openDirectory', 'createDirectory'],
			...(defaultPath && defaultPath.trim() ? { defaultPath } : {}),
		});
		if (result?.canceled) return null;
		const picked = result?.filePaths?.[0];
		return typeof picked === 'string' && picked.trim().length > 0 ? picked : null;
	} catch (error: unknown) {
		console.warn('[vault-exporter] Could not open the folder picker:', error);
		return null;
	}
}

/** Opens a folder in the OS file manager; false when the API is unavailable. */
export async function openFolder(folderPath: string): Promise<boolean> {
	const shell = resolveElectronShell();
	if (typeof shell?.openPath !== 'function') {
		console.warn('[vault-exporter] Cannot open "' + folderPath + '": no Electron shell available in this runtime.');
		return false;
	}
	try {
		const message = await shell.openPath(folderPath);
		return !message;
	} catch (error: unknown) {
		console.warn('[vault-exporter] Could not open ' + folderPath + ':', error);
		return false;
	}
}

/** Opens an http(s) URL in the OS default browser; false when unavailable. */
export async function openExternalUrl(url: string): Promise<boolean> {
	const trimmed = url.trim();
	if (!/^https?:\/\//i.test(trimmed)) return false;
	const shell = resolveElectronShell();
	if (typeof shell?.openExternal === 'function') {
		try {
			await shell.openExternal(trimmed);
			return true;
		} catch (error: unknown) {
			console.warn('[vault-exporter] Could not open URL ' + trimmed + ':', error);
		}
	}
	try {
		const hostWindow = (globalThis as { window?: { open?: (u: string, target?: string, features?: string) => unknown } }).window;
		if (typeof hostWindow?.open === 'function') {
			hostWindow.open(trimmed, '_blank', 'noopener,noreferrer');
			return true;
		}
	} catch (error: unknown) {
		console.warn('[vault-exporter] Could not open URL via window.open:', error);
	}
	return false;
}

/**
 * Starts a shell command detached from Obsidian (no window, output ignored).
 * Returns false when Node's child_process is unavailable or the spawn fails.
 */
export function runDetachedCommand(command: string, cwd?: string): boolean {
	try {
		const hostWindow = (globalThis as { window?: { require?: (id: string) => unknown } }).window;
		const loader = typeof hostWindow?.require === 'function'
			? hostWindow.require
			: typeof require === 'function' ? require : null;
		const childProcess = loader?.('child_process') as {
			spawn?: (cmd: string, options: Record<string, unknown>) => { unref?: () => void; on?: (event: string, cb: (err: unknown) => void) => void };
		} | null;
		if (typeof childProcess?.spawn !== 'function') return false;
		const child = childProcess.spawn(command, {
			shell: true, detached: true, windowsHide: true, stdio: 'ignore', ...(cwd ? { cwd } : {}),
		});
		child.on?.('error', (error) => console.warn('[vault-exporter] Post-export command failed:', error));
		child.unref?.();
		return true;
	} catch (error: unknown) {
		console.warn('[vault-exporter] Could not start the post-export command:', error);
		return false;
	}
}
