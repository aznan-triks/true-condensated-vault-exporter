/**
 * Changelog & Version History tab renderer (modeled after trello-vault-sync's ChangelogTabRenderer).
 */

import { Notice, requestUrl } from 'obsidian';
import {
	KNOWN_CHANGELOG_CATEGORIES,
	buildChangelogVersionCard,
	filterAndGroupChangelog,
	parseRawChangelogMarkdown,
	type ChangelogViewMode,
	type RawChangelogItem,
} from '../../core/changelog';
import { BUNDLED_CHANGELOG } from '../../core/bundledChangelog';

const CHANGELOG_RAW_URL = 'https://raw.githubusercontent.com/aznan-triks/true-condensated-vault-exporter/main/CHANGELOG.md';
const CHANGELOG_REPO_URL = 'https://github.com/aznan-triks/true-condensated-vault-exporter/blob/main/CHANGELOG.md';

export class ChangelogTabRenderer {
	private changelogRawMarkdown: string = BUNDLED_CHANGELOG;
	private changelogLoading = false;
	private changelogFetchedAt: Date | null = null;
	private clSearchQuery = '';
	private clSortOrder: 'desc' | 'asc' = 'desc';
	private clViewMode: ChangelogViewMode = 'all';
	private clActiveCats = new Set<string>(KNOWN_CHANGELOG_CATEGORIES);
	private clVersionFrom = 'all';
	private clVersionTo = 'all';
	private clContentContainer: HTMLElement | null = null;
	private clCounterEl: HTMLElement | null = null;
	private clTimeEl: HTMLElement | null = null;
	private clVersionFromSelect: HTMLSelectElement | null = null;
	private clVersionToSelect: HTMLSelectElement | null = null;
	private parsedCache: { markdown: string; introHtml: string; rawItems: RawChangelogItem[] } | null = null;

	constructor(private readonly onResetRequest: () => void) {}

	render(root: HTMLElement): void {
		const container = root.createDiv({ cls: 've-cl' });

		const headerCard = container.createDiv({ cls: 've-cl-header-card' });
		const info = headerCard.createDiv({ cls: 've-cl-header-card__info' });
		info.createEl('h4', { text: 'Changelog & Version History' });
		const subtitle = info.createEl('p');
		subtitle.createSpan({ text: 'Synced from GitHub repository (' });
		subtitle.createEl('a', {
			text: 'aznan-triks/true-condensated-vault-exporter',
			href: CHANGELOG_REPO_URL,
			cls: 've-cl-repo-link',
			attr: { target: '_blank', rel: 'noopener noreferrer' },
		});
		subtitle.createSpan({ text: ')' });

		const actions = headerCard.createDiv({ cls: 've-cl-header-card__actions' });
		const refreshBtn = actions.createEl('button', {
			text: this.changelogLoading ? 'Refreshing…' : 'Refresh from GitHub',
			attr: { type: 'button' },
		});
		refreshBtn.disabled = this.changelogLoading;
		refreshBtn.addEventListener('click', () => {
			void this.refreshFromGitHub(true);
		});

		this.clTimeEl = actions.createSpan({
			cls: 've-cl-time',
			text: this.changelogFetchedAt
				? `Last Git sync: ${this.changelogFetchedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
				: 'Bundled offline copy',
		});

		const controls = container.createDiv({ cls: 've-cl-controls' });
		const searchInput = controls.createEl('input', {
			type: 'text',
			cls: 've-cl-search',
			placeholder: 'Filter changelog entries…',
			value: this.clSearchQuery,
			attr: { 'aria-label': 'Filter changelog entries' },
		});
		searchInput.addEventListener('input', () => {
			this.clSearchQuery = searchInput.value;
			this.renderView();
		});

		const modeSelect = controls.createEl('select', { cls: 'dropdown ve-cl-select', attr: { 'aria-label': 'View mode' } });
		for (const [val, label] of [['all', 'All details'], ['plain', 'Plain summary'], ['tech', 'Technical']] as const) {
			modeSelect.createEl('option', { value: val, text: label });
		}
		modeSelect.value = this.clViewMode;
		modeSelect.addEventListener('change', () => {
			this.clViewMode = modeSelect.value as ChangelogViewMode;
			this.renderView();
		});

		const sortSelect = controls.createEl('select', { cls: 'dropdown ve-cl-select', attr: { 'aria-label': 'Sort order' } });
		sortSelect.createEl('option', { value: 'desc', text: 'Newest first' });
		sortSelect.createEl('option', { value: 'asc', text: 'Oldest first' });
		sortSelect.value = this.clSortOrder;
		sortSelect.addEventListener('change', () => {
			this.clSortOrder = sortSelect.value as 'desc' | 'asc';
			this.renderView();
		});

		this.clVersionFromSelect = controls.createEl('select', { cls: 'dropdown ve-cl-select', attr: { 'aria-label': 'From version' } });
		this.clVersionToSelect = controls.createEl('select', { cls: 'dropdown ve-cl-select', attr: { 'aria-label': 'To version' } });
		this.clVersionFromSelect.addEventListener('change', () => {
			this.clVersionFrom = this.clVersionFromSelect?.value ?? 'all';
			this.renderView();
		});
		this.clVersionToSelect.addEventListener('change', () => {
			this.clVersionTo = this.clVersionToSelect?.value ?? 'all';
			this.renderView();
		});

		const catRow = container.createDiv({ cls: 've-cl-cats' });
		for (const cat of KNOWN_CHANGELOG_CATEGORIES) {
			const pill = catRow.createEl('button', {
				text: cat,
				cls: 've-cl-cat-pill' + (this.clActiveCats.has(cat) ? ' is-active' : ''),
				attr: { type: 'button', 'aria-pressed': String(this.clActiveCats.has(cat)) },
			});
			pill.addEventListener('click', () => {
				if (this.clActiveCats.has(cat)) this.clActiveCats.delete(cat);
				else this.clActiveCats.add(cat);
				pill.toggleClass('is-active', this.clActiveCats.has(cat));
				pill.setAttribute('aria-pressed', String(this.clActiveCats.has(cat)));
				this.renderView();
			});
		}

		this.clCounterEl = container.createDiv({ cls: 've-cl-counter' });
		this.clContentContainer = container.createDiv({ cls: 've-cl-content' });
		this.renderView();
	}

	private getParsedChangelog(): { introHtml: string; rawItems: RawChangelogItem[] } {
		if (this.parsedCache && this.parsedCache.markdown === this.changelogRawMarkdown) {
			return { introHtml: this.parsedCache.introHtml, rawItems: this.parsedCache.rawItems };
		}
		const parsed = parseRawChangelogMarkdown(this.changelogRawMarkdown);
		this.parsedCache = { markdown: this.changelogRawMarkdown, ...parsed };
		return parsed;
	}

	private appendSafeHtml(parent: HTMLElement, html: string): void {
		const tpl = document.createElement('template');
		tpl.innerHTML = html;
		parent.appendChild(tpl.content.cloneNode(true));
	}

	private populateVersionSelects(rawItems: RawChangelogItem[]): void {
		if (!this.clVersionFromSelect || !this.clVersionToSelect) return;
		const uniqueVers = rawItems.map((i) => i.ver).filter((v, idx, a) => Boolean(v) && a.indexOf(v) === idx);
		const currentFrom = this.clVersionFrom;
		const currentTo = this.clVersionTo;

		this.clVersionFromSelect.empty();
		this.clVersionToSelect.empty();
		this.clVersionFromSelect.createEl('option', { value: 'all', text: 'All versions' });
		this.clVersionToSelect.createEl('option', { value: 'all', text: 'Latest version' });
		for (const ver of uniqueVers) {
			this.clVersionFromSelect.createEl('option', { value: ver, text: ver });
			this.clVersionToSelect.createEl('option', { value: ver, text: ver });
		}
		this.clVersionFromSelect.value = currentFrom;
		this.clVersionToSelect.value = currentTo;
	}

	private renderView(): void {
		if (!this.clContentContainer) return;
		const container = this.clContentContainer;
		container.empty();

		const { introHtml, rawItems } = this.getParsedChangelog();
		this.populateVersionSelects(rawItems);

		const result = filterAndGroupChangelog(rawItems, {
			searchQuery: this.clSearchQuery,
			viewMode: this.clViewMode,
			activeCats: this.clActiveCats,
			sortOrder: this.clSortOrder,
			versionFrom: this.clVersionFrom,
			versionTo: this.clVersionTo,
		});

		if (this.clCounterEl) {
			this.clCounterEl.setText(
				`${result.processedItems.length} / ${rawItems.length} version${rawItems.length === 1 ? '' : 's'}`
			);
		}

		if (result.processedItems.length === 0) {
			const empty = container.createDiv({ cls: 've-cl-empty' });
			empty.createDiv({ cls: 've-cl-empty__icon', text: '🔍' });
			empty.createDiv({ cls: 've-cl-empty__title', text: 'No matching release notes' });
			empty.createDiv({ cls: 've-cl-empty__desc', text: 'No versions match your active changelog filters.' });
			const resetBtn = empty.createEl('button', {
				cls: 'mod-cta',
				text: '🔄 Reset filters',
				attr: { type: 'button' },
			});
			resetBtn.addEventListener('click', () => {
				this.clSearchQuery = '';
				this.clSortOrder = 'desc';
				this.clViewMode = 'all';
				this.clActiveCats = new Set(KNOWN_CHANGELOG_CATEGORIES);
				this.clVersionFrom = 'all';
				this.clVersionTo = 'all';
				this.onResetRequest();
			});
			return;
		}

		if (introHtml) {
			const introEl = container.createDiv();
			this.appendSafeHtml(introEl, introHtml);
		}

		for (const group of result.dateGroups) {
			const groupEl = container.createDiv({ cls: 've-cl-date-group' });
			const headerEl = groupEl.createDiv({ cls: 've-cl-date-header' });
			headerEl.createSpan({ cls: 've-cl-date-header__title', text: '📅 ' + group.date });
			headerEl.createSpan({
				cls: 've-cl-counter',
				text: `${group.versions.length} version${group.versions.length === 1 ? '' : 's'}`,
			});

			const listEl = groupEl.createDiv({ cls: 've-cl-versions-list' });
			for (const item of group.versions) {
				const cardWrapper = listEl.createDiv();
				this.appendSafeHtml(cardWrapper, buildChangelogVersionCard(item));
			}
		}
	}

	private async refreshFromGitHub(forceRefresh = false): Promise<void> {
		if (this.changelogLoading) return;
		this.changelogLoading = true;
		this.clTimeEl?.setText('Fetching changelog from GitHub...');
		try {
			const headers = forceRefresh ? { 'Cache-Control': 'no-cache' } : undefined;
			const res = await requestUrl({
				url: CHANGELOG_RAW_URL,
				method: 'GET',
				headers,
				throw: false,
			});
			this.changelogLoading = false;
			if (res.status >= 200 && res.status < 300 && res.text) {
				this.changelogRawMarkdown = res.text;
				this.changelogFetchedAt = new Date();
				this.clTimeEl?.setText(
					`Last Git sync: ${this.changelogFetchedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
				);
				new Notice('Changelog updated from GitHub.');
				this.renderView();
			} else {
				this.clTimeEl?.setText('Git sync failed (using bundled changelog)');
				new Notice(`Could not fetch changelog from GitHub (HTTP ${res.status}).`);
			}
		} catch (err: unknown) {
			this.changelogLoading = false;
			const msg = err instanceof Error ? err.message : String(err);
			this.clTimeEl?.setText('Git sync error (using bundled changelog)');
			new Notice(`Could not fetch changelog from GitHub: ${msg}`);
		}
	}
}
