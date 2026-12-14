/**
 * Settings Tab for Vault Exporter.
 * Modular tabbed architecture modeled after trello-vault-sync:
 * header with live status badges, global search with jump links,
 * changed-from-default tracking & per-setting reset, and clean 6-tab navigation
 * highlighting NotebookLM & Google Drive workflows.
 */

import { App, Notice, PluginSettingTab, Setting } from 'obsidian';
import type VaultExporterPlugin from '../main';
import { DEFAULT_SETTINGS, ExporterSettings } from '../core/types';
import { effectiveSplitExtension, normalizeExtension } from '../core/extension';
import {
	isAbsoluteOutputPath,
	resolveConsolidatedExtensionPaths,
	usesExternalOutputFolder,
} from '../core/outputTarget';
import { notebooklmSyncStatus, resolveNotebooklmSyncFolder } from '../core/notebooklmSync';
import { sameSettingValue, setSettingAt, settingAt } from '../core/settingValue';
import { SPLIT_PRESETS, detectSplitPreset, previewSplitFiles } from '../features/exportSplit';
import { VaultPathSuggest } from '../ui/VaultPathSuggest';
import type { BooleanSettingKey, SettingsTabHost, StringListSettingKey } from './host';
import { renderGeneralTab } from './tabs/generalTab';
import { renderScopeTab } from './tabs/scopeTab';
import { renderOutputTab } from './tabs/outputTab';
import { renderNotebooklmTab } from './tabs/notebooklmTab';
import { renderHtmlAdvancedTab } from './tabs/htmlAdvancedTab';
import { ChangelogTabRenderer } from './tabs/changelogTab';

type SettingsSectionId = 'general' | 'scope' | 'output' | 'notebooklm' | 'html' | 'changelog';

interface SettingsSectionDefinition {
	id: SettingsSectionId;
	title: string;
	intro?: string;
}

const SETTINGS_SECTIONS: readonly SettingsSectionDefinition[] = [
	{
		id: 'general',
		title: 'General',
		intro: 'Document title, vault vs Google Drive / external output folder, stale file cleanup, and export feedback.',
	},
	{
		id: 'scope',
		title: 'Content & Scope',
		intro: 'Visually choose which folders and files to export or exclude, and configure Markdown cleaning rules.',
	},
	{
		id: 'output',
		title: 'Output & Split',
		intro: 'Customize file extensions, consolidated output paths, and split export presets for NotebookLM or mirrors.',
	},
	{
		id: 'notebooklm',
		title: 'NotebookLM & Sync',
		intro: 'Export cleanly to Google Drive for NotebookLM without any terminal, configure 500k-word chunking, or enable advanced CLI sync.',
	},
	{
		id: 'html',
		title: 'HTML & Advanced',
		intro: 'Personalize standalone HTML exports with a live preview, custom CSS, and batching performance.',
	},
	{
		id: 'changelog',
		title: 'Changelog',
	},
];

const RESETTABLE_KEYS: readonly (keyof ExporterSettings)[] = [
	'documentTitle',
	'rememberTargetSelection',
	'useExternalOutputFolder',
	'externalOutputFolder',
	'progressPanelAutoCloseSeconds',
	'autoRevealOutput',
	'postExportCommand',
	'cleanStaleExports',
	'notebooklmSyncEnabled',
	'notebooklmSyncMode',
	'notebooklmNotebookId',
	'notebooklmProfile',
	'notebooklmSyncScriptPath',
	'notebooklmMirrorDelete',
	'scopeRoot',
	'excludedFolders',
	'excludedFiles',
	'excludedPrefixes',
	'scopeTag',
	'outputExtension',
	'notebooklmOutputPath',
	'htmlOutputPath',
	'markdownOutputPath',
	'zipOutputPath',
	'splitMode',
	'splitFileExtension',
	'splitGroupFolder',
	'splitSubfolders',
	'splitSubfolderDepth',
	'splitSubfolderStyle',
	'splitOutputFolder',
	'stripFrontmatter',
	'renderDataview',
	'wikilinkFormat',
	'ignoredProperties',
	'includeCanvas',
	'customCss',
	'htmlTheme',
	'htmlAccentColor',
	'htmlFont',
	'htmlContentWidth',
	'htmlShowToc',
	'htmlShowSearch',
	'htmlShowPaths',
	'htmlShowMetadata',
	'htmlShowFooter',
	'htmlFooterText',
	'yieldEvery',
	'maxWordsPerFile',
];

export class VaultExporterSettingsTab extends PluginSettingTab implements SettingsTabHost {
	private saveTimer: number | null = null;
	private activeSectionId: SettingsSectionId = 'general';
	private searchQuery = '';
	private onlyChanged = false;
	private settingRowIndex = 0;

	private headerBadgesEl: HTMLElement | null = null;
	private summaryEl: HTMLElement | null = null;
	private sectionsEl: HTMLElement | null = null;
	private searchResultsEl: HTMLElement | null = null;
	private noResultsEl: HTMLElement | null = null;
	private extPreviewEl: HTMLElement | null = null;
	private splitPreviewEl: HTMLElement | null = null;
	private readonly changelogTab: ChangelogTabRenderer;

	constructor(app: App, readonly plugin: VaultExporterPlugin) {
		super(app, plugin);
		this.changelogTab = new ChangelogTabRenderer(() => this.display());
	}

	saveNow(): Promise<void> {
		if (this.saveTimer !== null) {
			window.clearTimeout(this.saveTimer);
			this.saveTimer = null;
		}
		return this.plugin.saveSettings();
	}

	scheduleSave(): void {
		if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => this.flushPendingSave(), 300);
	}

	/** Best-effort flush for tab close/plugin unload; live settings already changed. */
	flushPendingSave(): void {
		if (this.saveTimer === null) return;
		void this.saveNow().catch((error: unknown) => {
			console.error('[vault-exporter] Could not save settings:', error);
			new Notice('Could not save Vault Exporter settings. Your edits remain in memory; try saving again.');
		});
	}

	override hide(): void {
		this.flushPendingSave();
	}

	setExtPreviewEl(el: HTMLElement | null): void {
		this.extPreviewEl = el;
	}

	setSplitPreviewEl(el: HTMLElement | null): void {
		this.splitPreviewEl = el;
	}

	override display(): void {
		const { containerEl } = this;
		const scrollTop = containerEl.scrollTop;
		containerEl.empty();
		this.settingRowIndex = 0;
		this.extPreviewEl = null;
		this.splitPreviewEl = null;
		containerEl.addClass('ve-settings');

		this.renderHeader(containerEl);

		const searchWrap = containerEl.createDiv({ cls: 've-settings__search-wrap' });
		const search = new Setting(searchWrap)
			.setName('Find a setting')
			.setDesc('Search every category by name or description. Click a result to jump to it. Press Escape to clear.')
			.setClass('ve-settings__search');

		this.renderSummaryBar(containerEl);

		const searchResults = containerEl.createDiv({ cls: 've-settings__search-results' });
		searchResults.setAttribute('aria-live', 'polite');
		searchResults.hidden = true;
		this.searchResultsEl = searchResults;

		const tabBar = containerEl.createDiv({
			cls: 've-settings__tabs',
			attr: { role: 'tablist', 'aria-label': 'Settings categories' },
		});
		for (const def of SETTINGS_SECTIONS) {
			this.createSectionTab(tabBar, def);
		}

		const sections = containerEl.createDiv({ cls: 've-settings__sections' });
		this.sectionsEl = sections;

		const noResults = containerEl.createDiv({ cls: 've-settings__empty', text: 'No matching settings found.' });
		noResults.hidden = true;
		this.noResultsEl = noResults;

		const sectionElements = new Map<SettingsSectionId, HTMLElement>();
		for (const def of SETTINGS_SECTIONS) {
			sectionElements.set(def.id, this.createSection(sections, def));
		}

		search.addSearch((input) => {
			input.setPlaceholder('Search settings…');
			input.setValue(this.searchQuery);
			input.inputEl.setAttribute('aria-label', 'Search settings');
			const onUpdate = (val: string): void => {
				this.searchQuery = val.trim();
				this.filterSettings(sections, searchResults, noResults, this.searchQuery);
			};
			input.onChange(onUpdate);
			input.inputEl.addEventListener('input', () => onUpdate(input.inputEl.value));
			input.inputEl.addEventListener('keydown', (event) => {
				if (event.key === 'Escape') {
					event.preventDefault();
					input.setValue('');
					this.searchQuery = '';
					this.filterSettings(sections, searchResults, noResults, '');
				}
			});
		});

		renderGeneralTab(this, sectionElements.get('general')!);
		renderScopeTab(this, sectionElements.get('scope')!);
		renderOutputTab(this, sectionElements.get('output')!);
		renderNotebooklmTab(this, sectionElements.get('notebooklm')!);
		renderHtmlAdvancedTab(this, sectionElements.get('html')!);
		this.changelogTab.render(sectionElements.get('changelog')!);

		this.filterSettings(sections, searchResults, noResults, this.searchQuery);
		this.refreshLiveIndicators();
		containerEl.scrollTop = scrollTop;
	}

	createCard(parent: HTMLElement, title: string, desc?: string): HTMLElement {
		const card = parent.createDiv({ cls: 've-settings__card' });
		const head = card.createDiv({ cls: 've-settings__card-header' });
		const heading = new Setting(head).setName(title).setHeading();
		if (desc) {
			heading.setDesc(desc);
		}
		return card.createDiv({ cls: 've-settings__card-body' });
	}

	private renderHeader(root: HTMLElement): void {
		const header = root.createDiv({ cls: 've-settings__header' });
		const left = header.createDiv({ cls: 've-settings__header-main' });
		const titleRow = left.createDiv({ cls: 've-settings__header-title' });
		new Setting(titleRow).setName('Vault Exporter').setHeading();
		const ver = this.plugin.manifest?.version;
		if (ver) {
			titleRow.createSpan({ cls: 've-badge ve-badge--version', text: 'v' + ver });
		}
		left.createEl('p', {
			cls: 've-settings__intro',
			text: 'Export clean vault subsets to NotebookLM, Google Drive, Markdown, HTML, or ZIP — with interactive folder/file filtering and automatic NotebookLM sync.',
		});

		this.headerBadgesEl = header.createDiv({ cls: 've-settings__badges' });
		this.updateHeaderBadges();
	}

	updateHeaderBadges(): void {
		const badges = this.headerBadgesEl;
		if (!badges) return;
		badges.empty();
		const s = this.plugin.settings;

		if (usesExternalOutputFolder(s)) {
			badges.createSpan({ cls: 've-badge ve-badge--ok', text: 'Output: OS folder' });
		} else if (s.useExternalOutputFolder) {
			badges.createSpan({ cls: 've-badge ve-badge--warn', text: 'Output folder incomplete' });
		} else {
			badges.createSpan({ cls: 've-badge', text: 'Output: Vault' });
		}

		const exportFolder = resolveNotebooklmSyncFolder(s, this.plugin.gateway.getVaultBasePath?.() ?? null);
		const nlm = notebooklmSyncStatus(s, exportFolder);
		badges.createSpan({
			cls: 've-badge' + (nlm.ready ? ' ve-badge--ok' : s.notebooklmSyncEnabled ? ' ve-badge--warn' : ''),
			text: nlm.label,
		});

		const scopeParts: string[] = [];
		if (s.scopeRoot.trim()) scopeParts.push(s.scopeRoot.trim());
		if (s.scopeTag.trim()) scopeParts.push('#' + s.scopeTag.trim().replace(/^#+/, ''));
		if (scopeParts.length > 0) {
			badges.createSpan({ cls: 've-badge ve-badge--accent', text: 'Scope: ' + scopeParts.join(' · ') });
		} else {
			badges.createSpan({ cls: 've-badge', text: 'Scope: Whole vault' });
		}

		const globalExt = normalizeExtension(s.outputExtension);
		const splitExt = normalizeExtension(s.splitFileExtension);
		if (globalExt) {
			badges.createSpan({ cls: 've-badge ve-badge--accent', text: 'Extension: ' + globalExt });
		} else if (splitExt) {
			badges.createSpan({ cls: 've-badge ve-badge--accent', text: 'Split ext: ' + splitExt });
		} else {
			badges.createSpan({ cls: 've-badge', text: 'Extensions: Default' });
		}

		const activePreset = detectSplitPreset(s);
		const presetDef = SPLIT_PRESETS.find((preset) => preset.id === activePreset);
		badges.createSpan({
			cls: 've-badge',
			text: 'Split: ' + (presetDef ? presetDef.shortLabel : 'Custom'),
		});
	}

	private renderSummaryBar(root: HTMLElement): void {
		this.summaryEl = root.createDiv({ cls: 've-settings__summary' });
	}

	private updateSummaryBar(): void {
		const bar = this.summaryEl;
		if (!bar) return;
		const count = this.containerEl.querySelectorAll('.ve-setting--modified').length;
		bar.empty();
		bar.createSpan({
			cls: 've-settings__summary-text',
			text: count === 0
				? 'Every setting has its default value.'
				: `${count} setting${count === 1 ? '' : 's'} changed from default.`,
		});

		const actions = bar.createDiv({ cls: 've-settings__summary-actions' });
		if (count > 0 || this.onlyChanged) {
			const filterBtn = actions.createEl('button', {
				cls: 've-settings__only-changed-btn' + (this.onlyChanged ? ' is-active' : ''),
				text: this.onlyChanged ? 'Show all settings' : 'Show only changed',
				attr: { type: 'button', 'aria-pressed': String(this.onlyChanged) },
			});
			filterBtn.addEventListener('click', () => {
				this.onlyChanged = !this.onlyChanged;
				if (this.sectionsEl && this.searchResultsEl && this.noResultsEl) {
					this.filterSettings(this.sectionsEl, this.searchResultsEl, this.noResultsEl, this.searchQuery);
				}
				this.updateSummaryBar();
			});
		}

		if (count > 0) {
			const resetAllBtn = actions.createEl('button', {
				cls: 've-settings__reset-all-btn',
				text: 'Reset all to defaults',
				attr: { type: 'button' },
			});
			resetAllBtn.addEventListener('click', () => {
				void (async () => {
					const target = this.plugin.settings as unknown as Record<string, unknown>;
					for (const key of RESETTABLE_KEYS) {
						setSettingAt(target, key, structuredClone(DEFAULT_SETTINGS[key]));
					}
					this.onlyChanged = false;
					await this.saveNow();
					this.display();
				})();
			});
		}
	}

	private updateTabModifiedCounts(): void {
		for (const tab of Array.from(this.containerEl.querySelectorAll<HTMLButtonElement>('.ve-settings__tab'))) {
			const id = tab.dataset.sectionId;
			if (!id || id === 'changelog') continue;
			const section = this.containerEl.querySelector<HTMLElement>('#ve-settings-section-' + id);
			const modCount = section?.querySelectorAll('.ve-setting--modified').length ?? 0;
			let badge = tab.querySelector<HTMLElement>('.ve-settings__tab-count');
			if (modCount > 0) {
				if (!badge) badge = tab.createSpan({ cls: 've-settings__tab-count' });
				badge.setText(String(modCount));
			} else if (badge) {
				badge.remove();
			}
		}
	}

	refreshLiveIndicators(): void {
		this.updateHeaderBadges();
		this.updateSummaryBar();
		this.updateTabModifiedCounts();
	}

	track(row: HTMLElement, setting: Setting, key: keyof ExporterSettings): Setting {
		const settingsObj = this.plugin.settings as unknown as Record<string, unknown>;
		const initial = settingAt(DEFAULT_SETTINGS, key);
		const select = setting.controlEl.querySelector('select');
		const matchedOption = select
			? Array.from(select.options).find((candidate) => candidate.value === String(initial))
			: undefined;
		const formattedDefault = matchedOption?.text
			?? (typeof initial === 'boolean'
				? (initial ? 'on' : 'off')
				: Array.isArray(initial)
					? (initial.length === 0 ? 'empty' : initial.join(', '))
					: initial === ''
						? 'empty'
						: String(initial));
		setting.descEl.createDiv({ cls: 've-setting__default', text: 'Default: ' + formattedDefault });

		let resetEl: HTMLElement | null = null;
		setting.addExtraButton((button) => {
			button
				.setIcon('rotate-ccw')
				.setTooltip('Reset to default')
				.onClick(async () => {
					setSettingAt(settingsObj, key, structuredClone(initial));
					await this.saveNow();
					this.display();
				});
			resetEl = button.extraSettingsEl;
		});

		const refresh = (notify = true): void => {
			const modified = !sameSettingValue(settingAt(settingsObj, key), initial);
			row.toggleClass('ve-setting--modified', modified);
			resetEl?.toggleClass('is-hidden', !modified);
			if (notify) this.refreshLiveIndicators();
		};
		for (const evt of ['click', 'input', 'change']) {
			setting.controlEl.addEventListener(evt, () => refresh());
		}
		refresh(false);
		return setting;
	}

	group(root: HTMLElement, active: boolean): HTMLElement {
		return root.createDiv({ cls: active ? 've-settings__dependent' : 've-settings__dependent is-off' });
	}

	groupHint(root: HTMLElement, holder: HTMLElement, conditionText: string): void {
		if (!holder.hasClass('is-off')) return;
		const count = holder.querySelectorAll('.ve-settings-row').length;
		if (count > 0) {
			root.createDiv({
				cls: 've-settings__more',
				text: `${count} more setting${count === 1 ? '' : 's'} ${conditionText}.`,
			});
		}
	}

	updateExtensionPreview(): void {
		const el = this.extPreviewEl;
		if (!el) return;
		el.empty();
		const s = this.plugin.settings;
		const resolved = resolveConsolidatedExtensionPaths(s);
		const splitExt = effectiveSplitExtension(s);
		const cleanExt = normalizeExtension(s.outputExtension) || '.md';
		el.createSpan({ cls: 've-ext-preview__label', text: 'Effective filenames:' });
		for (const sample of [
			resolved.notebooklmOutputPath,
			resolved.htmlOutputPath,
			resolved.markdownOutputPath,
			'Split/*' + splitExt,
			'Note (clean export)' + cleanExt,
		]) {
			el.createEl('code', { cls: 've-ext-preview__chip', text: sample });
		}
	}

	updateSplitPreview(): void {
		const el = this.splitPreviewEl;
		if (!el) return;
		el.empty();
		const folders = this.plugin.gateway.getAllFolders();
		const allPreviewFiles = previewSplitFiles(this.plugin.settings, folders);
		const shown = allPreviewFiles.slice(0, 8);
		el.createDiv({
			cls: 've-split-preview__header',
			text: allPreviewFiles.length === 0
				? 'Split preview — no matching files in current scope.'
				: `Split preview — ${allPreviewFiles.length} file${allPreviewFiles.length === 1 ? '' : 's'} will be created:`,
		});
		if (shown.length > 0) {
			const list = el.createEl('ul', { cls: 've-split-preview__list' });
			for (const file of shown) {
				list.createEl('li').createEl('code', { text: file });
			}
			if (allPreviewFiles.length > shown.length) {
				el.createDiv({ cls: 've-split-preview__more', text: `…and ${allPreviewFiles.length - shown.length} more` });
			}
		}
	}

	updateHtmlPreview(): void {
		const preview = this.containerEl.querySelector<HTMLElement>('.ve-html-preview');
		if (!preview) return;
		const s = this.plugin.settings;
		preview.dataset.theme = s.htmlTheme;
		preview.dataset.font = s.htmlFont;
		preview.style.setProperty('--ve-preview-accent', s.htmlAccentColor);
		preview.style.maxWidth = s.htmlContentWidth + 'px';
	}

	describeExternalFolder(): string {
		const folder = this.plugin.settings.externalOutputFolder.trim();
		if (!this.plugin.settings.useExternalOutputFolder) {
			return 'Absolute folder that receives exports while the option above is on (e.g. a Google Drive desktop folder). Leave both off to keep writing into the vault.';
		}
		if (!folder) {
			return '⚠ No folder selected yet — exports still go into the vault. Use “Choose folder…” or type an absolute path.';
		}
		if (!isAbsoluteOutputPath(folder)) {
			return '⚠ “' + folder + '” is not an absolute path — exports still go into the vault. Use C:\\Exports or /example/Exports.';
		}
		return 'Every output path is re-created inside ' + folder + '.';
	}

	refreshExternalFolderDescription(setting: Setting): void {
		const invalid = this.plugin.settings.useExternalOutputFolder
			&& !isAbsoluteOutputPath(this.plugin.settings.externalOutputFolder);
		const firstText = setting.descEl.childNodes[0];
		if (firstText && firstText.nodeType === 3) {
			firstText.nodeValue = this.describeExternalFolder();
		} else {
			setting.descEl.prepend(document.createTextNode(this.describeExternalFolder()));
		}
		setting.settingEl.toggleClass('ve-settings__invalid', invalid);
	}

	async pickExternalOutputFolder(): Promise<string | null> {
		const picked = await this.plugin.gateway.pickOutputFolder(this.plugin.settings.externalOutputFolder);
		if (!picked) return null;
		this.plugin.settings.externalOutputFolder = picked;
		await this.saveNow();
		this.display();
		new Notice('External export folder: ' + picked);
		return picked;
	}

	private createSection(parent: HTMLElement, definition: SettingsSectionDefinition): HTMLElement {
		const sectionId = 've-settings-section-' + definition.id;
		const section = parent.createDiv({
			cls: 've-settings-section',
			attr: {
				id: sectionId,
				role: 'tabpanel',
				'aria-labelledby': 've-settings-tab-' + definition.id,
				'data-section-id': definition.id,
			},
		});

		const jumpBtn = section.createEl('button', {
			cls: 've-settings__search-jump is-hidden',
			text: `In tab: ${definition.title} — go there →`,
			attr: { type: 'button' },
		});
		jumpBtn.addEventListener('click', () => {
			this.searchQuery = '';
			this.onlyChanged = false;
			this.activeSectionId = definition.id;
			const searchInput = this.containerEl.querySelector<HTMLInputElement>('.ve-settings__search input');
			if (searchInput) searchInput.value = '';
			if (this.sectionsEl && this.searchResultsEl && this.noResultsEl) {
				this.filterSettings(this.sectionsEl, this.searchResultsEl, this.noResultsEl, '');
			}
			this.updateSummaryBar();
			section.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
		});

		if (definition.intro) {
			section.createEl('p', { cls: 've-settings__section-intro', text: definition.intro });
		}
		return section;
	}

	private createSectionTab(tabBar: HTMLElement, definition: SettingsSectionDefinition): void {
		const tab = tabBar.createEl('button', {
			cls: 've-settings__tab',
			attr: {
				id: 've-settings-tab-' + definition.id,
				type: 'button',
				role: 'tab',
				'aria-controls': 've-settings-section-' + definition.id,
				'aria-selected': 'false',
				'data-section-id': definition.id,
			},
		});
		tab.createSpan({ cls: 've-settings__tab-label', text: definition.title });
		tab.addEventListener('click', () => this.activateSection(definition.id));
		tab.addEventListener('keydown', (event) => {
			if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Home' && event.key !== 'End') return;
			event.preventDefault();
			const index = SETTINGS_SECTIONS.findIndex((section) => section.id === definition.id);
			const nextIndex = event.key === 'Home'
				? 0
				: event.key === 'End'
					? SETTINGS_SECTIONS.length - 1
					: (index + (event.key === 'ArrowRight' ? 1 : -1) + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length;
			const next = SETTINGS_SECTIONS[nextIndex];
			if (next) {
				this.activateSection(next.id);
				this.containerEl.querySelector<HTMLButtonElement>('#ve-settings-tab-' + next.id)?.focus();
			}
		});
	}

	private activateSection(sectionId: SettingsSectionId): void {
		if (!SETTINGS_SECTIONS.some((section) => section.id === sectionId)) return;
		this.activeSectionId = sectionId;
		this.updateSectionVisibility();
	}

	private updateSectionVisibility(): void {
		const isFiltering = this.searchQuery.length > 0 || this.onlyChanged;
		this.containerEl.toggleClass('ve-settings--searching', isFiltering);
		for (const tab of Array.from(this.containerEl.querySelectorAll<HTMLButtonElement>('.ve-settings__tab'))) {
			const isActive = !isFiltering && tab.dataset.sectionId === this.activeSectionId;
			tab.toggleClass('is-active', isActive);
			tab.setAttribute('aria-selected', String(isActive));
		}
		if (!isFiltering && this.sectionsEl) {
			for (const section of Array.from(this.sectionsEl.querySelectorAll<HTMLElement>('.ve-settings-section'))) {
				section.hidden = section.dataset.sectionId !== this.activeSectionId;
				section.querySelector('.ve-settings__search-jump')?.addClass('is-hidden');
				for (const row of Array.from(section.querySelectorAll<HTMLElement>('.ve-settings-row'))) {
					row.hidden = false;
				}
				for (const card of Array.from(section.querySelectorAll<HTMLElement>('.ve-settings__card'))) {
					card.hidden = false;
				}
			}
		}
	}

	createSetting(containerEl: HTMLElement, title: string, desc = ''): { row: HTMLElement; setting: Setting } {
		const row = containerEl.createDiv({ cls: 've-settings-row' });
		this.decorateSettingRow(row, title, desc);
		const setting = new Setting(row).setName(title);
		if (desc) setting.setDesc(desc);
		return { row, setting };
	}

	decorateSettingRow(row: HTMLElement, title: string, desc: string): void {
		this.settingRowIndex += 1;
		row.id = 've-setting-row-' + this.settingRowIndex;
		row.dataset.settingTitle = title;
		row.dataset.searchText = (title + ' ' + desc).toLowerCase();
	}

	renderToggleSetting(
		containerEl: HTMLElement,
		title: string,
		desc: string,
		key: BooleanSettingKey,
		rerenderOnChange = false
	): void {
		const entry = this.createSetting(containerEl, title, desc);
		entry.setting.addToggle((toggle) => {
			toggle.setValue(this.plugin.settings[key]);
			toggle.onChange(async (val) => {
				this.plugin.settings[key] = val;
				await this.saveNow();
				if (rerenderOnChange) {
					this.display();
				} else {
					this.refreshLiveIndicators();
				}
			});
		});
		this.track(entry.row, entry.setting, key);
	}

	renderStringListSetting(
		containerEl: HTMLElement,
		title: string,
		desc: string,
		items: string[],
		settingKey: StringListSettingKey,
		getCandidates?: () => string[],
		onSave?: (items: string[]) => Promise<void>,
		showQuickPills = false
	): void {
		const row = containerEl.createDiv({ cls: 've-settings-row ve-settings-row--list' });
		this.decorateSettingRow(row, title, desc);
		const setting = new Setting(row).setName(title).setDesc(desc);
		const listDiv = row.createDiv({ cls: 've-list-setting' });

		items.forEach((item, index) => {
			const itemRow = listDiv.createDiv({ cls: 've-list-item' });
			itemRow.createSpan({ text: item, cls: 've-list-item__text' });

			const delBtn = itemRow.createEl('button', { text: '✕', cls: 've-list-item__del', attr: { type: 'button' } });
			delBtn.title = 'Remove';
			delBtn.setAttribute('aria-label', 'Remove ' + item);
			delBtn.addEventListener('click', () => {
				void (async () => {
					const updated = items.filter((_, i) => i !== index);
					if (onSave) await onSave(updated);
					this.display();
				})();
			});
		});

		if (showQuickPills && getCandidates) {
			const candidates = getCandidates().filter((candidate) => !items.includes(candidate));
			if (candidates.length > 0) {
				const pillsContainer = row.createDiv({ cls: 've-quick-tags' });
				pillsContainer.createSpan({ text: 'Quick add:', cls: 've-quick-tags__label' });
				candidates.slice(0, 15).forEach((candidate) => {
					const pill = pillsContainer.createEl('button', { text: '+ ' + candidate, cls: 've-tag-pill', attr: { type: 'button' } });
					pill.title = 'Click to ignore property: ' + candidate;
					pill.addEventListener('click', () => {
						void (async () => {
							const updated = [...items, candidate];
							if (onSave) await onSave(updated);
							this.display();
						})();
					});
				});
			}
		}

		let newText = '';
		setting.addText((text) => {
			text.setPlaceholder('Add or search...');
			text.inputEl.setAttribute('aria-label', 'Add to ' + title);
			text.onChange((value) => {
				newText = value.trim();
			});
			text.inputEl.addEventListener('keydown', (event) => {
				if (event.key === 'Enter') {
					event.preventDefault();
					if (newText && !items.includes(newText)) {
						void (async () => {
							const updated = [...items, newText];
							if (onSave) await onSave(updated);
							this.display();
						})();
					}
				}
			});
			if (getCandidates) new VaultPathSuggest(this.app, text.inputEl, getCandidates);
		});

		setting.addButton((button) => {
			button.setButtonText('Add');
			button.setCta();
			button.onClick(async () => {
				if (newText && !items.includes(newText)) {
					const updated = [...items, newText];
					if (onSave) await onSave(updated);
					this.display();
				}
			});
		});

		this.track(row, setting, settingKey);
	}

	private filterSettings(
		sectionsContainer: HTMLElement,
		searchResultsEl: HTMLElement,
		noResultsEl: HTMLElement,
		rawQuery: string
	): void {
		const query = rawQuery.trim().toLowerCase();
		const isFiltering = query.length > 0 || this.onlyChanged;
		if (!isFiltering) {
			searchResultsEl.hidden = true;
			searchResultsEl.empty();
			noResultsEl.hidden = true;
			this.updateSectionVisibility();
			return;
		}

		this.containerEl.addClass('ve-settings--searching');
		const matchedRows: HTMLElement[] = [];

		for (const section of Array.from(sectionsContainer.querySelectorAll<HTMLElement>('.ve-settings-section'))) {
			let sectionMatches = 0;
			const rows = Array.from(section.querySelectorAll<HTMLElement>('.ve-settings-row'));
			for (const row of rows) {
				const text = (row.dataset.searchText ?? '') + ' ' + (row.textContent ?? '').toLowerCase();
				const queryMatch = !query || text.includes(query);
				const changedMatch = !this.onlyChanged || row.hasClass('ve-setting--modified');
				const visible = queryMatch && changedMatch;
				row.hidden = !visible;
				if (visible) {
					sectionMatches += 1;
					matchedRows.push(row);
					const details = row.closest<HTMLDetailsElement>('details');
					if (details) details.open = true;
				}
			}
			for (const card of Array.from(section.querySelectorAll<HTMLElement>('.ve-settings__card'))) {
				const cardHasVisible = Array.from(card.querySelectorAll<HTMLElement>('.ve-settings-row')).some((r) => !r.hidden);
				card.hidden = !cardHasVisible;
			}
			section.hidden = sectionMatches === 0;
			section.querySelector('.ve-settings__search-jump')?.toggleClass('is-hidden', sectionMatches === 0);
		}

		noResultsEl.hidden = matchedRows.length > 0;
		if (query.length > 0) {
			this.renderSearchResults(searchResultsEl, matchedRows, query);
		} else {
			searchResultsEl.hidden = true;
			searchResultsEl.empty();
		}
	}

	private renderSearchResults(containerEl: HTMLElement, rows: HTMLElement[], query: string): void {
		containerEl.empty();
		if (rows.length === 0) {
			containerEl.hidden = true;
			return;
		}
		containerEl.hidden = false;
		containerEl.createDiv({
			cls: 've-settings__search-summary',
			text: `${rows.length} matching setting${rows.length === 1 ? '' : 's'} for “${query}”`,
		});
		const list = containerEl.createDiv({ cls: 've-settings__search-list' });
		for (const row of rows.slice(0, 12)) {
			const title = row.dataset.settingTitle ?? 'Setting';
			const section = row.closest<HTMLElement>('.ve-settings-section');
			const sectionId = (section?.dataset.sectionId ?? 'general') as SettingsSectionId;
			const sectionLabel = SETTINGS_SECTIONS.find((def) => def.id === sectionId)?.title ?? sectionId;
			const btn = list.createEl('button', {
				cls: 've-settings__search-result',
				attr: { type: 'button' },
			});
			btn.createSpan({ cls: 've-settings__search-result-title', text: title });
			btn.createSpan({ cls: 've-settings__search-result-section', text: sectionLabel });
			btn.addEventListener('click', () => {
				this.searchQuery = '';
				this.onlyChanged = false;
				this.activeSectionId = sectionId;
				const searchInput = this.containerEl.querySelector<HTMLInputElement>('.ve-settings__search input');
				if (searchInput) searchInput.value = '';
				if (this.sectionsEl && this.searchResultsEl && this.noResultsEl) {
					this.filterSettings(this.sectionsEl, this.searchResultsEl, this.noResultsEl, '');
				}
				for (const prev of Array.from(this.containerEl.querySelectorAll('.ve-settings-row--targeted'))) {
					prev.removeClass('ve-settings-row--targeted');
				}
				const details = row.closest<HTMLDetailsElement>('details');
				if (details) details.open = true;
				row.addClass('ve-settings-row--targeted');
				row.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
			});
		}
	}
}
