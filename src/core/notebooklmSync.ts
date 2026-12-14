/**
 * Pure NotebookLM sync command builder & validation helpers.
 * No Obsidian or Node imports allowed.
 */

import { ExporterSettings } from './types';
import { usesExternalOutputFolder } from './outputTarget';

export interface NotebooklmSyncConfig {
	notebooklmSyncEnabled: boolean;
	notebooklmSyncMode: 'script' | 'command';
	notebooklmNotebookId: string;
	notebooklmProfile: string;
	notebooklmSyncScriptPath: string;
	notebooklmMirrorDelete: boolean;
	postExportCommand: string;
}

function quoteShellArg(value: string): string {
	const cleaned = value.replace(/[\r\n]/g, ' ').trim();
	if (!cleaned) return '""';
	return '"' + cleaned.replace(/"/g, '\\"') + '"';
}

/**
 * Extracts the notebook ID from either a raw ID or a full NotebookLM URL
 * (`https://notebooklm.google.com/notebook/<id>`).
 */
export function normalizeNotebooklmNotebookId(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed) return '';
	const match = trimmed.match(/notebooklm\.google\.com\/notebook\/([^/?#]+)/i);
	if (match?.[1]) {
		try {
			return decodeURIComponent(match[1]).trim();
		} catch {
			return match[1].trim();
		}
	}
	return trimmed;
}

/**
 * Builds the direct NotebookLM web URL for a notebook ID or URL, falling back
 * to the NotebookLM home page when no notebook is configured.
 */
export function buildNotebooklmUrl(notebookIdOrUrl: string): string {
	const id = normalizeNotebooklmNotebookId(notebookIdOrUrl);
	return id
		? 'https://notebooklm.google.com/notebook/' + encodeURIComponent(id)
		: 'https://notebooklm.google.com/';
}

/**
 * Resolves the effective folder that holds exported files for NotebookLM sync.
 */
export function resolveNotebooklmSyncFolder(settings: ExporterSettings, vaultBasePath: string | null): string {
	if (usesExternalOutputFolder(settings)) {
		return settings.externalOutputFolder.trim();
	}
	const split = settings.splitOutputFolder.trim();
	if (/^(?:[a-z]:[\\/]|[\\/]{1,2})/i.test(split)) {
		return split;
	}
	if (vaultBasePath && split) {
		return vaultBasePath.replace(/[\\/]+$/, '') + '/' + split.replace(/^[\\/]+/, '');
	}
	return vaultBasePath ?? '';
}

/**
 * Builds the shell command to run for NotebookLM sync, or empty string if
 * disabled or incomplete.
 */
export function buildNotebooklmSyncCommand(
	settings: NotebooklmSyncConfig,
	exportFolder: string,
	options?: { dryRun?: boolean; force?: boolean }
): string {
	if (settings.notebooklmSyncMode === 'command') {
		return settings.postExportCommand.trim();
	}
	const script = settings.notebooklmSyncScriptPath.trim();
	const notebookId = normalizeNotebooklmNotebookId(settings.notebooklmNotebookId);
	const folder = exportFolder.trim();
	if (!script || !notebookId || !folder) {
		return '';
	}
	const args: string[] = [
		'python',
		quoteShellArg(script),
		'--folder',
		quoteShellArg(folder),
		'--notebook',
		quoteShellArg(notebookId),
	];
	const profile = settings.notebooklmProfile.trim();
	if (profile) {
		args.push('--profile', quoteShellArg(profile));
	}
	if (settings.notebooklmMirrorDelete) {
		args.push('--mirror');
	}
	if (options?.dryRun) {
		args.push('--dry-run');
	}
	if (options?.force) {
		args.push('--force');
	}
	return args.join(' ');
}

/**
 * Returns a human-readable readiness status for NotebookLM sync settings.
 */
export function notebooklmSyncStatus(
	settings: NotebooklmSyncConfig,
	exportFolder: string
): { ready: boolean; label: string; detail: string } {
	if (!settings.notebooklmSyncEnabled) {
		return {
			ready: false,
			label: 'NotebookLM: Off',
			detail: 'Enable automatic NotebookLM sync to push exported files after each run.',
		};
	}
	if (settings.notebooklmSyncMode === 'command') {
		const cmd = settings.postExportCommand.trim();
		return cmd
			? { ready: true, label: 'NotebookLM: Custom cmd', detail: 'Runs your custom post-export command after each export.' }
			: { ready: false, label: 'NotebookLM: Incomplete', detail: 'Enter a custom sync command below.' };
	}
	const missing: string[] = [];
	const normalizedId = normalizeNotebooklmNotebookId(settings.notebooklmNotebookId);
	if (!settings.notebooklmSyncScriptPath.trim()) missing.push('sync script path');
	if (!normalizedId) missing.push('notebook ID');
	if (!exportFolder.trim()) missing.push('export folder');
	if (missing.length > 0) {
		return {
			ready: false,
			label: 'NotebookLM: Incomplete',
			detail: 'Missing: ' + missing.join(', ') + '.',
		};
	}
	return {
		ready: true,
		label: 'NotebookLM: Ready',
		detail: 'Syncs ' + exportFolder + ' to notebook ' + normalizedId + '.',
	};
}
