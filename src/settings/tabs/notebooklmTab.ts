/**
 * NotebookLM & Sync tab: no-terminal Google Drive workflow first, 500k-word
 * chunking, and a collapsible Advanced section for notebooklm-py / shell sync.
 */

import { Notice } from 'obsidian';
import {
	buildNotebooklmSyncCommand,
	buildNotebooklmUrl,
	normalizeNotebooklmNotebookId,
	notebooklmSyncStatus,
	resolveNotebooklmSyncFolder,
} from '../../core/notebooklmSync';
import { usesExternalOutputFolder } from '../../core/outputTarget';
import type { SettingsTabHost } from '../host';

export function renderNotebooklmTab(host: SettingsTabHost, root: HTMLElement): void {
	const s = host.plugin.settings;
	const getExportFolder = (): string =>
		resolveNotebooklmSyncFolder(s, host.plugin.gateway.getVaultBasePath?.() ?? null);
	const exportFolder = getExportFolder();
	const hasExternalFolder = usesExternalOutputFolder(s);
	const status = notebooklmSyncStatus(s, exportFolder);

	let previewCodeEl: HTMLElement | null = null;
	let openNotebookBtn: HTMLButtonElement | null = null;

	const refreshCommandPreview = (): void => {
		if (!previewCodeEl) return;
		const cmd = buildNotebooklmSyncCommand(s, getExportFolder());
		previewCodeEl.setText(cmd || 'Configure the fields above to generate the sync command.');
	};

	const refreshNotebookButton = (): void => {
		if (!openNotebookBtn) return;
		const hasNotebook = normalizeNotebooklmNotebookId(s.notebooklmNotebookId).length > 0;
		openNotebookBtn.setText(hasNotebook ? 'Open NotebookLM notebook' : 'Open NotebookLM');
		openNotebookBtn.setAttr('title', buildNotebooklmUrl(s.notebooklmNotebookId));
	};

	// 1. Primary no-terminal workflow: Google Drive -> NotebookLM
	const driveCard = host.createCard(
		root,
		'Google Drive → NotebookLM (No terminal required)',
		'The simplest workflow for everyday Obsidian users: export into a Google Drive folder, then open your export folder or NotebookLM in one click.'
	);

	const destBox = driveCard.createDiv({
		cls: 've-nlm-dest ' + (hasExternalFolder ? 've-nlm-dest--ok' : ''),
	});
	destBox.createSpan({
		cls: 've-nlm-dest__label',
		text: hasExternalFolder ? 'Export folder (external)' : 'Export folder (vault)',
	});
	destBox.createEl('code', {
		cls: 've-nlm-dest__path',
		text: exportFolder || 'Not configured yet',
	});

	const steps = driveCard.createEl('ol', { cls: 've-nlm-steps' });
	steps.createEl('li', {
		text: 'Choose a folder inside your Google Drive desktop folder (and enable Clean Stale Exported Files in General to remove old exports automatically).',
	});
	steps.createEl('li', {
		text: 'Optionally paste your NotebookLM notebook URL or ID below so the button opens your notebook directly.',
	});
	steps.createEl('li', {
		text: 'Run an export in Obsidian, then click Open export folder or Open NotebookLM to upload or refresh your Drive sources.',
	});

	const notebookId = host.createSetting(
		driveCard,
		'NotebookLM Notebook URL or ID',
		'Optional. Paste either the full notebooklm.google.com/notebook/<id> URL or just the notebook UUID.'
	);
	notebookId.setting.addText((text) => {
		text.setPlaceholder('https://notebooklm.google.com/notebook/xxxxxxxx-xxxx-...');
		text.setValue(s.notebooklmNotebookId);
		text.inputEl.addClass('ve-input-full');
		text.onChange((val) => {
			s.notebooklmNotebookId = val.trim();
			host.scheduleSave();
			refreshNotebookButton();
			refreshCommandPreview();
			host.updateHeaderBadges();
		});
	});
	host.track(notebookId.row, notebookId.setting, 'notebooklmNotebookId');

	const quickActions = driveCard.createDiv({ cls: 've-nlm-actions' });

	openNotebookBtn = quickActions.createEl('button', {
		cls: 'mod-cta',
		text: 'Open NotebookLM',
		attr: { type: 'button' },
	});
	refreshNotebookButton();
	openNotebookBtn.addEventListener('click', () => {
		void (async () => {
			const url = buildNotebooklmUrl(s.notebooklmNotebookId);
			const ok = await host.plugin.gateway.openExternalUrl(url);
			if (!ok) {
				new Notice('Could not open NotebookLM on this device.');
			}
		})();
	});

	const openFolderBtn = quickActions.createEl('button', {
		text: 'Open export folder',
		attr: { type: 'button' },
	});
	openFolderBtn.addEventListener('click', () => {
		void (async () => {
			const folder = getExportFolder();
			if (!folder) {
				new Notice('Choose an export folder first.');
				return;
			}
			const ok = await host.plugin.gateway.openOutputFolder(folder);
			if (!ok) {
				new Notice('Could not open the export folder on this device.');
			}
		})();
	});

	const pickDriveBtn = quickActions.createEl('button', {
		text: hasExternalFolder ? 'Change export folder…' : 'Choose Google Drive folder…',
		attr: { type: 'button' },
	});
	pickDriveBtn.addEventListener('click', () => {
		void (async () => {
			const picked = await host.pickExternalOutputFolder();
			if (picked && !s.useExternalOutputFolder) {
				s.useExternalOutputFolder = true;
				await host.saveNow();
				host.display();
			}
		})();
	});

	// 2. NotebookLM source limits & chunking
	const formatCard = host.createCard(
		root,
		'NotebookLM Source Limits & Formatting',
		'Built-in support for Google NotebookLM: automatic 500,000-word source chunking and clean output hygiene.'
	);

	const maxWords = host.createSetting(
		formatCard,
		'Max Words per File (NotebookLM chunking)',
		'Automatically split exported files into parts (e.g. Part 1, Part 2) when exceeding this word count. NotebookLM allows up to 500,000 words per source. Set to 0 to disable.'
	);
	maxWords.setting.addText((text) => {
		text.setPlaceholder('500000');
		text.setValue(String(s.maxWordsPerFile));
		text.onChange((val) => {
			const parsed = Number.parseInt(val.trim(), 10);
			s.maxWordsPerFile = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
			host.scheduleSave();
		});
	});
	host.track(maxWords.row, maxWords.setting, 'maxWordsPerFile');

	// 3. Collapsible Advanced CLI sync (notebooklm-py / custom shell command)
	const advancedDetails = root.createEl('details', {
		cls: 've-settings__card ve-nlm-advanced',
	});
	if (s.notebooklmSyncEnabled || s.postExportCommand.trim().length > 0) {
		advancedDetails.open = true;
	}

	const summary = advancedDetails.createEl('summary', { cls: 've-nlm-advanced__summary' });
	const summaryTitle = summary.createDiv({ cls: 've-nlm-advanced__title' });
	summaryTitle.createSpan({ text: 'Advanced: Automatic CLI Sync (notebooklm-py / shell command)' });
	summary.createSpan({
		cls: 've-badge ve-nlm-advanced__badge' + (status.ready ? ' ve-badge--ok' : s.notebooklmSyncEnabled ? ' ve-badge--warn' : ''),
		text: status.label,
	});

	const advancedBody = advancedDetails.createDiv({ cls: 've-nlm-advanced__body' });
	advancedBody.createEl('p', {
		cls: 've-nlm-advanced__desc',
		text: 'Optional power-user automation. Push exported files to NotebookLM automatically after each export using a local notebooklm-py script or custom shell command.',
	});

	const statusBanner = advancedBody.createDiv({
		cls: 've-nlm-status ' + (status.ready ? 've-nlm-status--ok' : s.notebooklmSyncEnabled ? 've-nlm-status--warn' : ''),
	});
	statusBanner.createSpan({ cls: 've-nlm-status__badge', text: status.label });
	statusBanner.createSpan({ cls: 've-nlm-status__detail', text: status.detail });

	host.renderToggleSetting(
		advancedBody,
		'Enable NotebookLM Sync After Export',
		'Automatically run your NotebookLM sync script or command after every successful export.',
		'notebooklmSyncEnabled',
		true
	);

	const syncGroup = host.group(advancedBody, s.notebooklmSyncEnabled);

	const modeSetting = host.createSetting(
		syncGroup,
		'Sync Mode',
		'Use a structured notebooklm-py folder sync script (recommended) or any custom post-export shell command.'
	);
	modeSetting.setting.addDropdown((drop) => {
		drop.addOption('script', 'Structured script (notebooklm-py)');
		drop.addOption('command', 'Custom post-export shell command');
		drop.setValue(s.notebooklmSyncMode);
		drop.onChange(async (val) => {
			if (val === 'script' || val === 'command') {
				s.notebooklmSyncMode = val;
				await host.saveNow();
				host.display();
			}
		});
	});
	host.track(modeSetting.row, modeSetting.setting, 'notebooklmSyncMode');

	const scriptGroup = host.group(syncGroup, s.notebooklmSyncMode === 'script');

	const scriptPath = host.createSetting(
		scriptGroup,
		'NotebookLM Sync Script Path',
		'Path to your Python NotebookLM sync script.'
	);
	scriptPath.setting.addText((text) => {
		text.setPlaceholder('/path/to/notebooklm-sync.py');
		text.setValue(s.notebooklmSyncScriptPath);
		text.inputEl.addClass('ve-input-full');
		text.onChange((val) => {
			s.notebooklmSyncScriptPath = val.trim();
			host.scheduleSave();
			refreshCommandPreview();
			host.updateHeaderBadges();
		});
	});
	host.track(scriptPath.row, scriptPath.setting, 'notebooklmSyncScriptPath');

	const profile = host.createSetting(
		scriptGroup,
		'NotebookLM Profile',
		'Optional notebooklm-py profile name (passed as --profile). Leave blank for the default profile.'
	);
	profile.setting.addText((text) => {
		text.setPlaceholder('e.g. work or personal');
		text.setValue(s.notebooklmProfile);
		text.onChange((val) => {
			s.notebooklmProfile = val.trim();
			host.scheduleSave();
			refreshCommandPreview();
		});
	});
	host.track(profile.row, profile.setting, 'notebooklmProfile');

	const mirrorToggle = host.createSetting(
		scriptGroup,
		'Mirror Deletions in NotebookLM (--mirror)',
		'Automatically delete .md/.txt sources in NotebookLM when their local exported file is removed or excluded.'
	);
	mirrorToggle.setting.addToggle((toggle) => {
		toggle.setValue(s.notebooklmMirrorDelete);
		toggle.onChange(async (val) => {
			s.notebooklmMirrorDelete = val;
			await host.saveNow();
			refreshCommandPreview();
			host.refreshLiveIndicators();
		});
	});
	host.track(mirrorToggle.row, mirrorToggle.setting, 'notebooklmMirrorDelete');

	host.groupHint(syncGroup, scriptGroup, 'when Structured script mode is selected');

	const postCommand = host.createSetting(
		advancedBody,
		'Run Command After Export',
		'Custom shell command started in the background, from the vault folder, after each successful export. Used in Custom command mode, or standalone when NotebookLM Sync above is off.'
	);
	postCommand.setting.addText((text) => {
		text.setPlaceholder('e.g. python scripts/notebooklm-sync.py my-notebook');
		text.setValue(s.postExportCommand);
		text.inputEl.addClass('ve-input-full');
		text.onChange((val) => {
			s.postExportCommand = val.trim();
			host.scheduleSave();
			refreshCommandPreview();
		});
	});
	host.track(postCommand.row, postCommand.setting, 'postExportCommand');

	const previewBox = syncGroup.createDiv({ cls: 've-nlm-preview' });
	previewBox.createDiv({ cls: 've-nlm-preview__label', text: 'Effective sync command' });
	previewCodeEl = previewBox.createEl('code', { cls: 've-nlm-preview__code' });
	refreshCommandPreview();

	const actionsRow = previewBox.createDiv({ cls: 've-nlm-preview__actions' });
	const dryRunBtn = actionsRow.createEl('button', { text: 'Test sync (dry run)', attr: { type: 'button' } });
	dryRunBtn.addEventListener('click', () => {
		const cmd = buildNotebooklmSyncCommand(s, getExportFolder(), { dryRun: true });
		if (!cmd) {
			new Notice('Complete the NotebookLM sync settings first.');
			return;
		}
		const ok = host.plugin.gateway.runPostExportCommand(cmd);
		new Notice(ok ? 'NotebookLM dry-run sync started.' : 'Could not start the sync command on this device.');
	});

	const syncNowBtn = actionsRow.createEl('button', { cls: 'mod-cta', text: 'Sync to NotebookLM now', attr: { type: 'button' } });
	syncNowBtn.addEventListener('click', () => {
		const cmd = buildNotebooklmSyncCommand(s, getExportFolder(), { force: true });
		if (!cmd) {
			new Notice('Complete the NotebookLM sync settings first.');
			return;
		}
		const ok = host.plugin.gateway.runPostExportCommand(cmd);
		new Notice(ok ? 'NotebookLM sync started in the background.' : 'Could not start the sync command on this device.');
	});

	host.groupHint(advancedBody, syncGroup, 'when NotebookLM Sync After Export is enabled');
}
