/**
 * Output & Split tab: file extensions, consolidated output paths, split presets,
 * split depth/naming/subfolders, and live split path preview.
 */

import { Setting } from 'obsidian';
import {
	COMMON_EXPORT_EXTENSIONS,
	normalizeExtension,
	replaceFileExtension,
} from '../../core/extension';
import {
	SPLIT_PRESETS,
	applySplitPreset,
	detectSplitPreset,
	isCandidateSplitFolder,
} from '../../features/exportSplit';
import { VaultPathSuggest } from '../../ui/VaultPathSuggest';
import type { SettingsTabHost } from '../host';

export function renderOutputTab(host: SettingsTabHost, root: HTMLElement): void {
	const s = host.plugin.settings;

	const extCard = host.createCard(
		root,
		'File Extensions & Consolidated Outputs',
		'Choose custom file extensions and where consolidated NotebookLM, HTML, Markdown, and ZIP files are written.'
	);

	renderGlobalExtensionSetting(host, extCard);

	renderConsolidatedPathSetting(
		host,
		extCard,
		'NotebookLM Consolidated Output',
		'Vault-relative path, or an absolute file path on desktop, for the NotebookLM text file.',
		'notebooklmOutputPath'
	);
	renderConsolidatedPathSetting(
		host,
		extCard,
		'HTML Consolidated Output',
		'Vault-relative path, or an absolute file path on desktop, for the HTML document.',
		'htmlOutputPath'
	);
	renderConsolidatedPathSetting(
		host,
		extCard,
		'Markdown Consolidated Output',
		'Vault-relative path, or an absolute file path on desktop, for the consolidated Markdown document.',
		'markdownOutputPath'
	);

	const zipOut = host.createSetting(extCard, 'ZIP Bundle Output', 'Where the ZIP bundle (all consolidated formats + split files) is written. Vault-relative or absolute path.');
	zipOut.setting.addText((text) => {
		text.setValue(s.zipOutputPath);
		text.onChange((val) => {
			s.zipOutputPath = val.trim();
			host.scheduleSave();
		});
		new VaultPathSuggest(host.app, text.inputEl, () => host.plugin.gateway.getAllFiles());
	});
	host.track(zipOut.row, zipOut.setting, 'zipOutputPath');

	const splitCard = host.createCard(
		root,
		'Split Exports',
		'Split your vault into one file per folder group (ideal for NotebookLM sources) or a 1-to-1 Markdown mirror.'
	);

	renderSplitPresetsSetting(host, splitCard);

	const splitModeSetting = host.createSetting(splitCard, 'Split Export Mode', 'Choose one text file per folder group, or one cleaned Markdown file for each note.');
	splitModeSetting.setting.addDropdown((drop) => {
		drop.addOption('folder-grouped', 'Folder-grouped (1 file per folder group)');
		drop.addOption('individual-files', 'Individual notes (1-to-1 per note)');
		drop.setValue(s.splitMode);
		drop.onChange(async (val) => {
			if (val === 'folder-grouped' || val === 'individual-files') {
				s.splitMode = val;
				await host.saveNow();
				host.display();
			}
		});
	});
	host.track(splitModeSetting.row, splitModeSetting.setting, 'splitMode');

	renderSplitExtensionSetting(host, splitCard);

	const folderGroupedGroup = host.group(splitCard, s.splitMode === 'folder-grouped');

	const splitGroup = host.createSetting(folderGroupedGroup, 'Split Group Folder', 'Folder-grouped mode: each direct subfolder of this folder becomes one file. Empty = scope root.');
	splitGroup.setting.addText((text) => {
		text.setValue(s.splitGroupFolder);
		text.onChange((val) => {
			s.splitGroupFolder = val.trim();
			host.scheduleSave();
			host.updateSplitPreview();
		});
		new VaultPathSuggest(host.app, text.inputEl, () => host.plugin.gateway.getAllFolders());
	});
	host.track(splitGroup.row, splitGroup.setting, 'splitGroupFolder');

	const splitNaming = host.createSetting(
		folderGroupedGroup,
		'Split Subfolder Naming',
		'Folder-grouped mode: choose how subfolder split files are named and organized inside the split destination folder.'
	);
	splitNaming.setting.addDropdown((drop) => {
		drop.addOption('flat-prefixed', 'Flat with parent prefix — Parent - Subfolder.txt (recommended for NotebookLM)');
		drop.addOption('flat-leaf', 'Flat with subfolder name only — Subfolder.txt (auto-disambiguates on collision)');
		drop.addOption('flat-underscored', 'Flat with underscore path — Parent_Subfolder.txt');
		drop.addOption('nested', 'Mirrored subfolder tree — Parent/Subfolder.txt');
		drop.setValue(s.splitSubfolderStyle);
		drop.onChange(async (val) => {
			if (val === 'flat-prefixed' || val === 'flat-leaf' || val === 'flat-underscored' || val === 'nested') {
				s.splitSubfolderStyle = val;
				await host.saveNow();
				host.display();
			}
		});
	});
	host.track(splitNaming.row, splitNaming.setting, 'splitSubfolderStyle');

	const splitDepth = host.createSetting(
		folderGroupedGroup,
		'Split Subfolder Depth',
		'Folder-grouped mode: choose whether subfolder splitting applies to selected folders (1 level or recursive) or automatically across the entire scope.'
	);
	splitDepth.setting.addDropdown((drop) => {
		drop.addOption('direct', 'Selected folders — direct subfolders (1 level per selected folder)');
		drop.addOption('recursive', 'Selected folders — all nested subfolders (recursive)');
		drop.addOption('all-two-levels', 'Entire scope — main folders & direct subfolders (2 levels everywhere)');
		drop.addOption('all-recursive', 'Entire scope — every folder & nested subfolder recursively');
		drop.setValue(s.splitSubfolderDepth);
		drop.onChange(async (val) => {
			if (val === 'direct' || val === 'recursive' || val === 'all-two-levels' || val === 'all-recursive') {
				s.splitSubfolderDepth = val;
				await host.saveNow();
				host.display();
			}
		});
	});
	host.track(splitDepth.row, splitDepth.setting, 'splitSubfolderDepth');

	renderSplitSubfoldersSetting(host, folderGroupedGroup);
	host.groupHint(splitCard, folderGroupedGroup, 'when Folder-grouped split mode is selected');

	const splitDest = host.createSetting(splitCard, 'Split Files Destination Folder', 'Vault-relative folder or absolute disk path (desktop only) for split files.');
	splitDest.setting.addText((text) => {
		text.setValue(s.splitOutputFolder);
		text.inputEl.addClass('ve-input-full');
		text.onChange((val) => {
			s.splitOutputFolder = val.trim();
			host.scheduleSave();
			host.updateSplitPreview();
		});
		new VaultPathSuggest(host.app, text.inputEl, () => host.plugin.gateway.getAllFolders());
	});
	host.track(splitDest.row, splitDest.setting, 'splitOutputFolder');

	renderSplitPreview(host, splitCard);
}

function refreshExtensionPills(container: HTMLElement, activeValue: string): void {
	const norm = normalizeExtension(activeValue);
	for (const btn of Array.from(container.querySelectorAll<HTMLButtonElement>('.ve-ext-pill'))) {
		const val = btn.dataset.ext ?? btn.dataset.splitExt ?? '';
		const isActive = val === norm;
		btn.toggleClass('is-active', isActive);
		btn.setAttribute('aria-pressed', String(isActive));
	}
}

function renderGlobalExtensionSetting(host: SettingsTabHost, containerEl: HTMLElement): void {
	const s = host.plugin.settings;
	const entry = host.createSetting(
		containerEl,
		'Export File Extension',
		'Choose any file extension for exported documents and split files (e.g. .md, .txt, .mdx, .org, .llm.txt). Leave empty to keep each format’s own default extension.'
	);
	let inputRef: HTMLInputElement | null = null;

	entry.setting.addText((text) => {
		inputRef = text.inputEl;
		text.setValue(s.outputExtension);
		text.setPlaceholder('Default per format (or type e.g. .md, .txt, .mdx, .ctx)');
		text.onChange((val) => {
			s.outputExtension = normalizeExtension(val);
			host.scheduleSave();
			host.updateExtensionPreview();
			host.updateSplitPreview();
			refreshExtensionPills(pillsRow, s.outputExtension);
			host.updateHeaderBadges();
		});
	});
	host.track(entry.row, entry.setting, 'outputExtension');

	const pillsRow = entry.row.createDiv({ cls: 've-ext-pills' });
	pillsRow.createSpan({ cls: 've-quick-tags__label', text: 'Quick extension:' });
	const allChoices = ['', ...COMMON_EXPORT_EXTENSIONS];
	for (const extChoice of allChoices) {
		const label = extChoice === '' ? 'Auto (default)' : extChoice;
		const pill = pillsRow.createEl('button', {
			text: label,
			cls: 've-ext-pill',
			attr: {
				type: 'button',
				'data-ext': extChoice,
				'aria-pressed': String(normalizeExtension(s.outputExtension) === extChoice),
			},
		});
		pill.addEventListener('click', () => {
			void (async () => {
				s.outputExtension = extChoice;
				if (inputRef) inputRef.value = extChoice;
				await host.saveNow();
				host.display();
			})();
		});
	}
	refreshExtensionPills(pillsRow, s.outputExtension);

	const previewEl = entry.row.createDiv({ cls: 've-ext-preview' });
	host.setExtPreviewEl(previewEl);
	host.updateExtensionPreview();
}

function renderSplitExtensionSetting(host: SettingsTabHost, containerEl: HTMLElement): void {
	const s = host.plugin.settings;
	const entry = host.createSetting(
		containerEl,
		'Split File Extension',
		'Custom extension specifically for split exports (both folder-grouped and individual notes). Leave empty to follow Export File Extension or the mode default (.txt / .md).'
	);
	let inputRef: HTMLInputElement | null = null;

	entry.setting.addText((text) => {
		inputRef = text.inputEl;
		text.setValue(s.splitFileExtension);
		text.setPlaceholder('Auto (.txt for folder groups, .md for notes) — or any .ext');
		text.onChange((val) => {
			s.splitFileExtension = normalizeExtension(val);
			host.scheduleSave();
			host.updateExtensionPreview();
			host.updateSplitPreview();
			refreshExtensionPills(pillsRow, s.splitFileExtension);
			host.updateHeaderBadges();
		});
	});
	host.track(entry.row, entry.setting, 'splitFileExtension');

	const pillsRow = entry.row.createDiv({ cls: 've-ext-pills' });
	pillsRow.createSpan({ cls: 've-quick-tags__label', text: 'Quick split extension:' });
	for (const extChoice of ['', '.txt', '.md', '.markdown', '.mdx', '.org', '.rst', '.adoc', '.html', '.json']) {
		const pill = pillsRow.createEl('button', {
			text: extChoice === '' ? 'Auto' : extChoice,
			cls: 've-ext-pill',
			attr: {
				type: 'button',
				'data-split-ext': extChoice,
				'aria-pressed': String(normalizeExtension(s.splitFileExtension) === extChoice),
			},
		});
		pill.addEventListener('click', () => {
			void (async () => {
				s.splitFileExtension = extChoice;
				if (inputRef) inputRef.value = extChoice;
				await host.saveNow();
				host.display();
			})();
		});
	}
	refreshExtensionPills(pillsRow, s.splitFileExtension);
}

function renderConsolidatedPathSetting(
	host: SettingsTabHost,
	containerEl: HTMLElement,
	title: string,
	desc: string,
	key: 'notebooklmOutputPath' | 'htmlOutputPath' | 'markdownOutputPath'
): void {
	const s = host.plugin.settings;
	const entry = host.createSetting(containerEl, title, desc);
	let inputRef: HTMLInputElement | null = null;

	entry.setting.addText((text) => {
		inputRef = text.inputEl;
		text.setValue(s[key]);
		text.onChange((val) => {
			s[key] = val.trim();
			host.scheduleSave();
			host.updateExtensionPreview();
		});
		new VaultPathSuggest(host.app, text.inputEl, () => host.plugin.gateway.getAllFiles());
	});
	host.track(entry.row, entry.setting, key);

	const quickRow = entry.row.createDiv({ cls: 've-ext-pills ve-ext-pills--compact' });
	quickRow.createSpan({ cls: 've-quick-tags__label', text: 'Set path extension:' });
	for (const ext of ['.txt', '.md', '.markdown', '.mdx', '.html', '.org']) {
		const btn = quickRow.createEl('button', {
			text: ext,
			cls: 've-ext-pill ve-ext-pill--sm',
			attr: { type: 'button' },
		});
		btn.title = 'Switch ' + title + ' to ' + ext;
		btn.addEventListener('click', () => {
			void (async () => {
				const updated = replaceFileExtension(s[key], ext);
				s[key] = updated;
				if (inputRef) inputRef.value = updated;
				await host.saveNow();
				host.display();
			})();
		});
	}
}

function renderSplitPresetsSetting(host: SettingsTabHost, containerEl: HTMLElement): void {
	const s = host.plugin.settings;
	const row = containerEl.createDiv({ cls: 've-settings-row ve-settings-row--presets' });
	host.decorateSettingRow(row, 'Split Presets', 'Quick one-click layouts for split exports (NotebookLM, flat leaf, folder tree, or Markdown mirror).');
	new Setting(row)
		.setName('Split Presets')
		.setDesc('Apply a curated combination of Split Export Mode, Subfolder Depth, and Subfolder Naming in one click.');

	const activePreset = detectSplitPreset(s);
	const pills = row.createDiv({ cls: 've-preset-pills' });
	for (const preset of SPLIT_PRESETS) {
		const isActive = activePreset === preset.id;
		const btn = pills.createEl('button', {
			cls: 've-preset-pill' + (isActive ? ' is-active' : ''),
			attr: {
				type: 'button',
				'data-preset-id': preset.id,
				'aria-pressed': String(isActive),
				title: preset.description,
			},
		});
		btn.createSpan({ cls: 've-preset-pill__title', text: preset.label });
		btn.createSpan({ cls: 've-preset-pill__desc', text: preset.description });
		btn.addEventListener('click', () => {
			void (async () => {
				applySplitPreset(s, preset.id);
				await host.saveNow();
				host.display();
			})();
		});
	}
}

function renderSplitPreview(host: SettingsTabHost, containerEl: HTMLElement): void {
	const row = containerEl.createDiv({ cls: 've-settings-row ve-settings-row--preview' });
	host.decorateSettingRow(row, 'Split Output Preview', 'Live sample of the split filenames that will be generated with the current settings.');
	const box = row.createDiv({ cls: 've-split-preview' });
	host.setSplitPreviewEl(box);
	host.updateSplitPreview();
}

function renderSplitSubfoldersSetting(host: SettingsTabHost, containerEl: HTMLElement): void {
	const s = host.plugin.settings;
	const title = 'Split Subfolders';
	const desc = 'Folders whose own subfolders should also be split into individual files (when using Selected folders depth).';
	const row = containerEl.createDiv({ cls: 've-settings-row ve-settings-row--list' });
	host.decorateSettingRow(row, title, desc);
	const setting = new Setting(row).setName(title).setDesc(desc);
	const listDiv = row.createDiv({ cls: 've-list-setting' });

	s.splitSubfolders.forEach((item, index) => {
		const itemRow = listDiv.createDiv({ cls: 've-list-item' });
		const isRecursive = item.endsWith('/**');
		const isDirect = !isRecursive && item.endsWith('/*');
		const baseFolder = isRecursive ? item.slice(0, -3) : isDirect ? item.slice(0, -2) : item;
		itemRow.createSpan({ text: baseFolder, cls: 've-list-item__text' });

		const modeBtn = itemRow.createEl('button', {
			text: isRecursive ? 'Recursive (/**)' : isDirect ? 'Direct (/*)' : 'Default',
			cls: 've-list-item__mode',
			attr: { type: 'button' },
		});
		modeBtn.title = 'Cycle depth override for this folder: Default → Direct (/*) → Recursive (/**)';
		modeBtn.addEventListener('click', () => {
			void (async () => {
				const nextEntry = isRecursive ? baseFolder : isDirect ? baseFolder + '/**' : baseFolder + '/*';
				const updated = [...s.splitSubfolders];
				updated[index] = nextEntry;
				s.splitSubfolders = updated;
				await host.saveNow();
				host.display();
			})();
		});

		const delBtn = itemRow.createEl('button', { text: '✕', cls: 've-list-item__del', attr: { type: 'button' } });
		delBtn.title = 'Remove';
		delBtn.setAttribute('aria-label', 'Remove ' + item);
		delBtn.addEventListener('click', () => {
			void (async () => {
				s.splitSubfolders = s.splitSubfolders.filter((_, i) => i !== index);
				await host.saveNow();
				host.display();
			})();
		});
	});

	const candidates = host.plugin.gateway.getAllFolders()
		.filter((folder) => isCandidateSplitFolder(folder, s))
		.filter((folder) => !s.splitSubfolders.includes(folder));
	if (candidates.length > 0) {
		const pills = row.createDiv({ cls: 've-quick-tags' });
		pills.createSpan({ text: 'Quick add:', cls: 've-quick-tags__label' });
		candidates.slice(0, 12).forEach((candidate) => {
			const pill = pills.createEl('button', { text: '+ ' + candidate, cls: 've-tag-pill', attr: { type: 'button' } });
			pill.addEventListener('click', () => {
				void (async () => {
					s.splitSubfolders = [...s.splitSubfolders, candidate];
					await host.saveNow();
					host.display();
				})();
			});
		});
	}

	let newText = '';
	const addFolder = async (): Promise<void> => {
		if (!newText || s.splitSubfolders.includes(newText)) return;
		s.splitSubfolders = [...s.splitSubfolders, newText];
		await host.saveNow();
		host.display();
	};
	setting.addText((text) => {
		text.setPlaceholder('Add folder path…');
		text.inputEl.setAttribute('aria-label', 'Add to ' + title);
		text.onChange((value) => {
			newText = value.trim();
		});
		text.inputEl.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				void addFolder();
			}
		});
		new VaultPathSuggest(host.app, text.inputEl, () => host.plugin.gateway.getAllFolders());
	});
	setting.addButton((button) => {
		button.setButtonText('Add');
		button.setCta();
		button.onClick(async () => {
			await addFolder();
		});
	});

	host.track(row, setting, 'splitSubfolders');
}
