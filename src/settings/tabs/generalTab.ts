/**
 * General tab: identity, destination (vault vs external/Drive folder), and export behavior.
 */

import { Notice } from 'obsidian';
import { PROGRESS_PANEL_AUTO_CLOSE_OPTIONS } from '../../core/types';
import { isAbsoluteOutputPath } from '../../core/outputTarget';
import type { SettingsTabHost } from '../host';

export function renderGeneralTab(host: SettingsTabHost, root: HTMLElement): void {
	const generalCard = host.createCard(
		root,
		'General',
		'Choose the document title written at the top of consolidated exports and sidebar memory.'
	);

	const docTitle = host.createSetting(generalCard, 'Document Title', 'Title written at the top of consolidated exports.');
	docTitle.setting.addText((text) => {
		text.setValue(host.plugin.settings.documentTitle);
		text.onChange((val) => {
			host.plugin.settings.documentTitle = val.trim();
			host.scheduleSave();
		});
	});
	host.track(docTitle.row, docTitle.setting, 'documentTitle');

	host.renderToggleSetting(
		generalCard,
		'Remember Sidebar Targets',
		'Restore the last selected export targets when you reopen Vault Exporter.',
		'rememberTargetSelection'
	);

	const destCard = host.createCard(
		root,
		'Output Destination (Vault or Google Drive / External Folder)',
		'Write exports inside the vault or redirect every file to an external OS folder (for example a Google Drive desktop folder).'
	);

	const extToggle = host.createSetting(
		destCard,
		'Export to an External Folder',
		'Write every output into a folder outside the vault instead of writing the configured output paths inside it. Relative paths keep their subfolders; absolute paths keep only their file or folder name. Requires an absolute folder path, for example C:\\Exports or /example/Exports.'
	);
	extToggle.setting.addToggle((toggle) => {
		toggle.setValue(host.plugin.settings.useExternalOutputFolder);
		toggle.onChange(async (value) => {
			host.plugin.settings.useExternalOutputFolder = value;
			await host.saveNow();
			if (value && !isAbsoluteOutputPath(host.plugin.settings.externalOutputFolder)) {
				const picked = await host.pickExternalOutputFolder();
				if (!picked) {
					new Notice('No external folder selected — exports keep going into the vault.');
				}
			}
			host.refreshExternalFolderDescription(externalFolder.setting);
			host.updateHeaderBadges();
		});
	});
	host.track(extToggle.row, extToggle.setting, 'useExternalOutputFolder');

	const externalFolder = host.createSetting(destCard, 'External Folder', host.describeExternalFolder());
	externalFolder.setting.addText((text) => {
		text.setValue(host.plugin.settings.externalOutputFolder);
		text.setPlaceholder('C:\\Exports or /example/Exports');
		text.inputEl.addClass('ve-input-full');
		text.onChange((value) => {
			host.plugin.settings.externalOutputFolder = value.trim();
			host.scheduleSave();
			host.refreshExternalFolderDescription(externalFolder.setting);
			host.updateHeaderBadges();
		});
	});
	externalFolder.setting.addButton((button) => {
		button.setButtonText('Choose folder…');
		button.setTooltip('Open the system folder picker');
		button.onClick(async () => {
			await host.pickExternalOutputFolder();
		});
	});
	externalFolder.setting.addExtraButton((button) => {
		button.setIcon('folder-open');
		button.setTooltip('Open the external folder in the file manager');
		button.onClick(async () => {
			const folder = host.plugin.settings.externalOutputFolder.trim();
			if (!isAbsoluteOutputPath(folder)) {
				new Notice('Choose an absolute external folder first.');
				return;
			}
			if (!(await host.plugin.gateway.openOutputFolder(folder))) {
				new Notice('Could not open the external folder on this device.');
			}
		});
	});
	host.track(externalFolder.row, externalFolder.setting, 'externalOutputFolder');
	host.refreshExternalFolderDescription(externalFolder.setting);

	host.renderToggleSetting(
		destCard,
		'Clean Stale Exported Files',
		'After a successful export, delete old exported files in the output folder that were not produced by this run. Keeps Google Drive and NotebookLM free of renamed or excluded leftovers.',
		'cleanStaleExports'
	);

	const behaviorCard = host.createCard(
		root,
		'Export Feedback & Behavior',
		'Control what happens right after an export completes.'
	);

	host.renderToggleSetting(
		behaviorCard,
		'Reveal Output After Success',
		'Automatically reveal the first exported file in the desktop file manager when an export succeeds.',
		'autoRevealOutput'
	);

	const autoClose = host.createSetting(
		behaviorCard,
		'Progress Panel Auto-Close',
		'Choose how long the panel stays visible after a successful export. Cancelled and failed panels remain visible for review. Select Never to keep successful results until closed.'
	);
	autoClose.setting.addDropdown((drop) => {
		for (const seconds of PROGRESS_PANEL_AUTO_CLOSE_OPTIONS) {
			drop.addOption(String(seconds), seconds === 0 ? 'Never (keep open)' : seconds + ' seconds');
		}
		drop.setValue(String(host.plugin.settings.progressPanelAutoCloseSeconds));
		drop.onChange(async (value) => {
			const seconds = Number(value);
			if (PROGRESS_PANEL_AUTO_CLOSE_OPTIONS.some((option) => option === seconds)) {
				host.plugin.settings.progressPanelAutoCloseSeconds = seconds;
				await host.saveNow();
				host.refreshLiveIndicators();
			}
		});
	});
	host.track(autoClose.row, autoClose.setting, 'progressPanelAutoCloseSeconds');
}
