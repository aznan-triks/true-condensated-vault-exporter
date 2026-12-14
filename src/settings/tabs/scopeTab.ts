/**
 * Content & Scope tab: scope root/tag, interactive visual folder/file selector,
 * manual exclusion rules, and Markdown processing options.
 */

import { Notice } from 'obsidian';
import { compileFilter, isFileIncluded, pathKey, reservedOutputPaths } from '../../core/filter';
import { resolveOutputSettings } from '../../core/outputTarget';
import { VaultPathSuggest } from '../../ui/VaultPathSuggest';
import type { SettingsTabHost } from '../host';

const COMMON_NOISE_FOLDERS = [
	'archives',
	'archive',
	'vendor',
	'upstream',
	'third_party',
	'backups',
	'legacy',
	'test-vault',
] as const;

export function renderScopeTab(host: SettingsTabHost, root: HTMLElement): void {
	const s = host.plugin.settings;

	const scopeCard = host.createCard(
		root,
		'Vault Scope',
		'Limit exports to a specific subfolder or tag, or leave blank to export the whole vault.'
	);

	const scopeRoot = host.createSetting(scopeCard, 'Scope Root', 'Vault-relative root folder to scan. Leave empty to scan the entire vault.');
	scopeRoot.setting.addText((text) => {
		text.setValue(s.scopeRoot);
		text.setPlaceholder('e.g. Notes or leave blank');
		text.onChange((val) => {
			s.scopeRoot = val.trim();
			host.scheduleSave();
			host.updateHeaderBadges();
		});
		new VaultPathSuggest(host.app, text.inputEl, () => host.plugin.gateway.getAllFolders());
	});
	host.track(scopeRoot.row, scopeRoot.setting, 'scopeRoot');

	const scopeTag = host.createSetting(scopeCard, 'Scope Tag', 'When set, only notes carrying this tag (body or frontmatter) are exported. Canvas files are excluded while a tag is active.');
	scopeTag.setting.addText((text) => {
		text.setValue(s.scopeTag);
		text.setPlaceholder('e.g. #research or research');
		text.onChange((val) => {
			s.scopeTag = val.trim();
			host.scheduleSave();
			host.updateHeaderBadges();
		});
	});
	host.track(scopeTag.row, scopeTag.setting, 'scopeTag');

	// Interactive Folder & File Tree Selector
	renderInteractiveSelectorCard(host, root);

	const rulesCard = host.createCard(
		root,
		'Exclusion Rules',
		'Fine-grained folder, file, and prefix blacklists synced with the interactive selector above.'
	);

	host.renderStringListSetting(
		rulesCard,
		'Excluded Folders',
		'Folders completely excluded from exports (with interactive autocomplete).',
		s.excludedFolders,
		'excludedFolders',
		() => host.plugin.gateway.getAllFolders(),
		async (newList) => {
			s.excludedFolders = newList;
			await host.saveNow();
		}
	);

	host.renderStringListSetting(
		rulesCard,
		'Excluded Files',
		'Exact filenames or paths to exclude (with interactive autocomplete).',
		s.excludedFiles,
		'excludedFiles',
		() => host.plugin.gateway.getAllFiles(),
		async (newList) => {
			s.excludedFiles = newList;
			await host.saveNow();
		}
	);

	host.renderStringListSetting(
		rulesCard,
		'Excluded Folder Prefixes',
		'Prefixes that trigger exclusion on any subfolder (e.g. 00_).',
		s.excludedPrefixes,
		'excludedPrefixes',
		undefined,
		async (newList) => {
			s.excludedPrefixes = newList;
			await host.saveNow();
		}
	);

	const procCard = host.createCard(
		root,
		'Markdown Processing',
		'Configure how Canvas boards, YAML frontmatter, Dataview queries, and wikilinks are cleaned.'
	);

	host.renderToggleSetting(
		procCard,
		'Include Obsidian .canvas Files',
		'Extract text nodes and note links from .canvas files into clean text (visual reading order, groups as sections).',
		'includeCanvas'
	);
	host.renderToggleSetting(
		procCard,
		'Strip Frontmatter',
		'Remove YAML frontmatter block from exported document bodies.',
		'stripFrontmatter'
	);
	host.renderToggleSetting(
		procCard,
		'Render In-Memory Dataview Queries',
		'Evaluate ```dataview blocks into static markdown tables during export. Supports and/or, comparisons (=, !=, >, <, >=, <=), in (…), like "wild*card", contains/startswith/endswith.',
		'renderDataview'
	);

	const wikilink = host.createSetting(procCard, 'Wikilink Handling', 'Format for converting [[wikilinks]]. Canonical-alias shows the note title and alias as Title (Alias). Markdown links resolve to real vault paths.');
	wikilink.setting.addDropdown((drop) => {
		drop.addOption('canonical-alias', 'Note title and alias: Title (Alias)');
		drop.addOption('clean-text', 'Clean text (Display alias or note title)');
		drop.addOption('keep-wikilink', 'Keep raw [[wikilinks]]');
		drop.addOption('markdown', 'Standard [Markdown](links) — resolved to real paths');
		drop.setValue(s.wikilinkFormat);
		drop.onChange(async (val) => {
			if (val === 'canonical-alias' || val === 'clean-text' || val === 'keep-wikilink' || val === 'markdown') {
				s.wikilinkFormat = val;
				await host.saveNow();
				host.refreshLiveIndicators();
			}
		});
	});
	host.track(wikilink.row, wikilink.setting, 'wikilinkFormat');

	host.renderStringListSetting(
		procCard,
		'Ignored Frontmatter Properties',
		'YAML properties omitted from consolidated export metadata, including category, order, status and tags. Individual split files keep the original frontmatter unless Strip Frontmatter is enabled. Autocomplete detects properties in your vault notes.',
		s.ignoredProperties,
		'ignoredProperties',
		() => host.plugin.gateway.getAllFrontmatterKeys(),
		async (newList) => {
			s.ignoredProperties = newList;
			await host.saveNow();
		},
		true
	);
}

function renderInteractiveSelectorCard(host: SettingsTabHost, root: HTMLElement): void {
	const s = host.plugin.settings;
	const card = host.createCard(
		root,
		'Interactive Folder & File Selector',
		'Check or uncheck vault folders and files directly to control what gets exported to Drive and NotebookLM.'
	);

	const row = card.createDiv({ cls: 've-settings-row ve-settings-row--picker' });
	host.decorateSettingRow(row, 'Interactive Folder & File Selector', 'Toggle vault folders and files included or excluded from export.');

	const allFolders = host.plugin.gateway.getAllFolders()
		.filter((folder) => !folder.split('/').some((seg) => seg.startsWith('.')))
		.sort((a, b) => a.localeCompare(b));
	const allFiles = (host.plugin.gateway.getVaultFilesInfo?.(s.includeCanvas) ?? [])
		.map((f) => f.path)
		.filter((p) => !p.split('/').some((seg) => seg.startsWith('.')))
		.sort((a, b) => a.localeCompare(b));

	const toolbar = row.createDiv({ cls: 've-picker__toolbar' });
	const filterInput = toolbar.createEl('input', {
		type: 'text',
		cls: 've-picker__search',
		placeholder: 'Filter folders or files…',
		attr: { 'aria-label': 'Filter folders or files' },
	});
	const modeSelect = toolbar.createEl('select', {
		cls: 'dropdown ve-picker__mode',
		attr: { 'aria-label': 'Picker view mode' },
	});
	modeSelect.createEl('option', { value: 'folders', text: 'Folders (' + allFolders.length + ')' });
	modeSelect.createEl('option', { value: 'files', text: 'Files (' + allFiles.length + ')' });

	const noiseBtn = toolbar.createEl('button', {
		cls: 've-picker__action',
		text: 'Exclude common noise',
		attr: { type: 'button', title: 'Add archives, vendor, upstream, third_party, backups, legacy, test-vault to Excluded Folders' },
	});
	noiseBtn.addEventListener('click', () => {
		void (async () => {
			const lowerExisting = new Set(s.excludedFolders.map((f) => f.toLowerCase()));
			const added: string[] = [];
			for (const item of COMMON_NOISE_FOLDERS) {
				if (!lowerExisting.has(item)) {
					s.excludedFolders.push(item);
					added.push(item);
				}
			}
			if (added.length === 0) {
				new Notice('All common noise folders are already excluded.');
				return;
			}
			await host.saveNow();
			new Notice('Excluded ' + added.length + ' noise folder pattern(s).');
			host.display();
		})();
	});

	const statsEl = row.createDiv({ cls: 've-picker__stats' });
	const listEl = row.createDiv({ cls: 've-picker__list' });

	const renderList = (): void => {
		listEl.empty();
		const q = filterInput.value.trim().toLowerCase();
		const reserved = reservedOutputPaths(resolveOutputSettings(s), {
			vaultBasePath: host.plugin.gateway.getVaultBasePath?.() ?? null,
			alreadyResolved: true,
		});
		const compiled = compileFilter({
			scopeRoot: s.scopeRoot,
			excludedFolders: s.excludedFolders,
			excludedFiles: s.excludedFiles,
			excludedPrefixes: s.excludedPrefixes,
			includeCanvas: s.includeCanvas,
			reservedPaths: reserved,
		});
		const includedCount = allFiles.filter((p) => isFileIncluded(p, compiled)).length;
		statsEl.setText(`${includedCount} of ${allFiles.length} exportable files currently included · ${s.excludedFolders.length} excluded folder rule(s) · ${s.excludedFiles.length} excluded file rule(s)`);

		const viewMode = modeSelect.value;
		if (viewMode === 'folders') {
			const matching = allFolders.filter((f) => !q || f.toLowerCase().includes(q));
			if (matching.length === 0) {
				listEl.createDiv({ cls: 've-picker__empty', text: allFolders.length === 0 ? 'No folders found in this vault.' : 'No matching folders.' });
				return;
			}
			const excludedSet = new Set(s.excludedFolders.map((f) => pathKey(f).toLowerCase()));
			for (const folder of matching.slice(0, 120)) {
				const normFolder = pathKey(folder).toLowerCase();
				const directlyExcluded = excludedSet.has(normFolder);
				const ancestorExcluded = !directlyExcluded && folder.split('/').some((seg, idx, arr) => {
					const prefix = arr.slice(0, idx + 1).join('/').toLowerCase();
					return excludedSet.has(seg.toLowerCase()) || excludedSet.has(prefix);
				});
				const included = !directlyExcluded && !ancestorExcluded;
				const itemEl = listEl.createEl('label', { cls: 've-picker__item' + (included ? '' : ' is-excluded') });
				const cb = itemEl.createEl('input', { type: 'checkbox' });
				cb.checked = included;
				cb.disabled = ancestorExcluded;
				const depth = folder.split('/').length - 1;
				itemEl.style.paddingLeft = (8 + Math.min(depth, 5) * 14) + 'px';
				itemEl.createSpan({ cls: 've-picker__path', text: '📁 ' + folder });
				if (ancestorExcluded) {
					itemEl.createSpan({ cls: 've-picker__tag', text: 'excluded by parent' });
				}
				cb.addEventListener('change', () => {
					void (async () => {
						if (cb.checked) {
							s.excludedFolders = s.excludedFolders.filter((entry) => pathKey(entry).toLowerCase() !== normFolder);
						} else if (!s.excludedFolders.some((entry) => pathKey(entry).toLowerCase() === normFolder)) {
							s.excludedFolders = [...s.excludedFolders, folder];
						}
						await host.saveNow();
						host.display();
					})();
				});
			}
			if (matching.length > 120) {
				listEl.createDiv({ cls: 've-picker__more', text: `Showing 120 of ${matching.length} folders — type above to narrow.` });
			}
		} else {
			const matching = allFiles.filter((f) => !q || f.toLowerCase().includes(q));
			if (matching.length === 0) {
				listEl.createDiv({ cls: 've-picker__empty', text: allFiles.length === 0 ? 'No notes found in this vault.' : 'No matching files.' });
				return;
			}
			const excludedFilesSet = new Set(s.excludedFiles.map((f) => pathKey(f).toLowerCase()));
			for (const file of matching.slice(0, 120)) {
				const normFile = pathKey(file).toLowerCase();
				const included = isFileIncluded(file, compiled);
				const directlyExcluded = excludedFilesSet.has(normFile);
				const excludedByFolder = !included && !directlyExcluded;
				const itemEl = listEl.createEl('label', { cls: 've-picker__item' + (included ? '' : ' is-excluded') });
				const cb = itemEl.createEl('input', { type: 'checkbox' });
				cb.checked = included;
				cb.disabled = excludedByFolder;
				itemEl.createSpan({ cls: 've-picker__path', text: '📄 ' + file });
				if (excludedByFolder) {
					itemEl.createSpan({ cls: 've-picker__tag', text: 'excluded by folder/scope' });
				}
				cb.addEventListener('change', () => {
					void (async () => {
						if (cb.checked) {
							s.excludedFiles = s.excludedFiles.filter((entry) => pathKey(entry).toLowerCase() !== normFile);
						} else if (!s.excludedFiles.some((entry) => pathKey(entry).toLowerCase() === normFile)) {
							s.excludedFiles = [...s.excludedFiles, file];
						}
						await host.saveNow();
						host.display();
					})();
				});
			}
			if (matching.length > 120) {
				listEl.createDiv({ cls: 've-picker__more', text: `Showing 120 of ${matching.length} files — type above to narrow.` });
			}
		}
	};

	filterInput.addEventListener('input', renderList);
	modeSelect.addEventListener('change', renderList);
	renderList();
}
