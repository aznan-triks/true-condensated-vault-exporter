/**
 * NotebookLM & Sync tab: chunking, notebooklm-py / MCP sync automation, live preview & test actions.
 */

import { Notice } from 'obsidian';
import { buildNotebooklmSyncCommand, notebooklmSyncStatus, resolveNotebooklmSyncFolder } from '../../core/notebooklmSync';
import type { SettingsTabHost } from '../host';

export function renderNotebooklmTab(host: SettingsTabHost, root: HTMLElement): void {
	const s = host.plugin.settings;
	const exportFolder = resolveNotebooklmSyncFolder(s, host.plugin.gateway.getVaultBasePath?.() ?? null);
	const status = notebooklmSyncStatus(s, exportFolder);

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

	const syncCard = host.createCard(
		root,
		'Automatic NotebookLM Sync (notebooklm-py / MCP)',
		'Push exported files to a NotebookLM notebook automatically after each export, and optionally remove excluded or deleted sources.'
	);

	const statusBanner = syncCard.createDiv({
		cls: 've-nlm-status ' + (status.ready ? 've-nlm-status--ok' : s.notebooklmSyncEnabled ? 've-nlm-status--warn' : ''),
	});
	statusBanner.createSpan({ cls: 've-nlm-status__badge', text: status.label });
	statusBanner.createSpan({ cls: 've-nlm-status__detail', text: status.detail });

	host.renderToggleSetting(
		syncCard,
		'Enable NotebookLM Sync After Export',
		'Automatically run your NotebookLM sync script or command after every successful export.',
		'notebooklmSyncEnabled',
		true
	);

	const syncGroup = host.group(syncCard, s.notebooklmSyncEnabled);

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

	let previewCodeEl: HTMLElement | null = null;
	const refreshCommandPreview = (): void => {
		if (!previewCodeEl) return;
		const folder = resolveNotebooklmSyncFolder(s, host.plugin.gateway.getVaultBasePath?.() ?? null);
		const cmd = buildNotebooklmSyncCommand(s, folder);
		previewCodeEl.setText(cmd || 'Configure the fields above to generate the sync command.');
	};

	const scriptGroup = host.group(syncGroup, s.notebooklmSyncMode === 'script');

	const scriptPath = host.createSetting(
		scriptGroup,
		'NotebookLM Sync Script Path',
		'Path to your Python NotebookLM sync script.'
	);
	scriptPath.setting.addText((text) => {
		text.setPlaceholder('/path/to/notebooklm-sync.py');
		text.setValue(s.notebooklmSyncScriptPath);
		text.inputEl.style.width = '100%';
		text.onChange((val) => {
			s.notebooklmSyncScriptPath = val.trim();
			host.scheduleSave();
			refreshCommandPreview();
			host.updateHeaderBadges();
		});
	});
	host.track(scriptPath.row, scriptPath.setting, 'notebooklmSyncScriptPath');

	const notebookId = host.createSetting(
		scriptGroup,
		'NotebookLM Notebook ID',
		'UUID of the target NotebookLM notebook (the ID in its notebooklm.google.com/notebook/<id> URL).'
	);
	notebookId.setting.addText((text) => {
		text.setPlaceholder('xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx');
		text.setValue(s.notebooklmNotebookId);
		text.inputEl.style.width = '100%';
		text.onChange((val) => {
			s.notebooklmNotebookId = val.trim();
			host.scheduleSave();
			refreshCommandPreview();
			host.updateHeaderBadges();
		});
	});
	host.track(notebookId.row, notebookId.setting, 'notebooklmNotebookId');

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
		syncCard,
		'Run Command After Export',
		'Custom shell command started in the background, from the vault folder, after each successful export. Used in Custom command mode, or standalone when NotebookLM Sync above is off.'
	);
	postCommand.setting.addText((text) => {
		text.setPlaceholder('e.g. python scripts/notebooklm-sync.py my-notebook');
		text.setValue(s.postExportCommand);
		text.inputEl.style.width = '100%';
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
		const folder = resolveNotebooklmSyncFolder(s, host.plugin.gateway.getVaultBasePath?.() ?? null);
		const cmd = buildNotebooklmSyncCommand(s, folder, { dryRun: true });
		if (!cmd) {
			new Notice('Complete the NotebookLM sync settings first.');
			return;
		}
		const ok = host.plugin.gateway.runPostExportCommand(cmd);
		new Notice(ok ? 'NotebookLM dry-run sync started.' : 'Could not start the sync command on this device.');
	});

	const syncNowBtn = actionsRow.createEl('button', { cls: 'mod-cta', text: 'Sync to NotebookLM now', attr: { type: 'button' } });
	syncNowBtn.addEventListener('click', () => {
		const folder = resolveNotebooklmSyncFolder(s, host.plugin.gateway.getVaultBasePath?.() ?? null);
		const cmd = buildNotebooklmSyncCommand(s, folder, { force: true });
		if (!cmd) {
			new Notice('Complete the NotebookLM sync settings first.');
			return;
		}
		const ok = host.plugin.gateway.runPostExportCommand(cmd);
		new Notice(ok ? 'NotebookLM sync started in the background.' : 'Could not start the sync command on this device.');
	});

	host.groupHint(syncCard, syncGroup, 'when NotebookLM Sync After Export is enabled');

	const infoCard = host.createCard(
		root,
		'Google Drive & MCP Workflow Tip',
		'How to keep Obsidian, Google Drive, and NotebookLM continuously clean.'
	);
	const tipList = infoCard.createEl('ul', { cls: 've-nlm-tips' });
	tipList.createEl('li', { text: 'Point External Folder (General tab) to your Google Drive desktop folder and enable Clean Stale Exported Files.' });
	tipList.createEl('li', { text: 'Use Content & Scope to exclude archives, vendor/upstream docs, and test folders before exporting.' });
	tipList.createEl('li', { text: 'Enable NotebookLM Sync with Mirror Deletions so notebooklm-py / MCP stays 1:1 with your clean export folder.' });
}
