/**
 * HTML & Advanced tab: standalone HTML appearance + live preview, custom CSS, and expert tuning.
 */

import type { SettingsTabHost } from '../host';

export function renderHtmlAdvancedTab(host: SettingsTabHost, root: HTMLElement): void {
	const s = host.plugin.settings;

	const htmlCard = host.createCard(
		root,
		'HTML Personalization',
		'Customize the standalone HTML export palette, typography, reading width, navigation, and metadata with a live preview.'
	);

	const htmlTheme = host.createSetting(htmlCard, 'HTML Color Theme', 'Choose whether the standalone HTML export follows the viewer or always uses a light or dark palette.');
	htmlTheme.setting.addDropdown((drop) => {
		drop.addOption('system', 'Follow system preference');
		drop.addOption('light', 'Light');
		drop.addOption('dark', 'Dark');
		drop.setValue(s.htmlTheme);
		drop.onChange(async (val) => {
			if (val === 'system' || val === 'light' || val === 'dark') {
				s.htmlTheme = val;
				host.updateHtmlPreview();
				await host.saveNow();
				host.refreshLiveIndicators();
			}
		});
	});
	host.track(htmlTheme.row, htmlTheme.setting, 'htmlTheme');

	const htmlAccent = host.createSetting(htmlCard, 'HTML Accent Color', 'Personalize links, callouts, and focused controls. Custom CSS can still override --ve-accent.');
	htmlAccent.setting.addColorPicker((picker) => {
		picker.setValue(s.htmlAccentColor);
		picker.onChange(async (value) => {
			if (/^#[0-9a-f]{6}$/i.test(value)) {
				s.htmlAccentColor = value.toLowerCase();
				host.updateHtmlPreview();
				await host.saveNow();
				host.refreshLiveIndicators();
			}
		});
	});
	host.track(htmlAccent.row, htmlAccent.setting, 'htmlAccentColor');

	const htmlFont = host.createSetting(htmlCard, 'HTML Typography', 'Choose a comfortable system sans-serif, book-style serif, or monospace look for the exported document.');
	htmlFont.setting.addDropdown((drop) => {
		drop.addOption('system', 'System sans-serif');
		drop.addOption('serif', 'Serif');
		drop.addOption('monospace', 'Monospace');
		drop.setValue(s.htmlFont);
		drop.onChange(async (val) => {
			if (val === 'system' || val === 'serif' || val === 'monospace') {
				s.htmlFont = val;
				host.updateHtmlPreview();
				await host.saveNow();
				host.refreshLiveIndicators();
			}
		});
	});
	host.track(htmlFont.row, htmlFont.setting, 'htmlFont');

	const widthDescription = 'Maximum reading width for the document column. Current: ';
	const widthEntry = host.createSetting(htmlCard, 'HTML Reading Width', widthDescription + s.htmlContentWidth + ' px.');
	widthEntry.setting.addSlider((slider) => {
		slider.setLimits(680, 1400, 20);
		slider.setValue(s.htmlContentWidth);
		slider.setDynamicTooltip();
		slider.sliderEl.setAttribute('aria-label', 'HTML reading width');
		slider.onChange(async (value) => {
			const width = Math.round(Math.min(1400, Math.max(680, value)) / 20) * 20;
			s.htmlContentWidth = width;
			if (widthEntry.setting.descEl.firstChild) {
				widthEntry.setting.descEl.firstChild.nodeValue = widthDescription + width + ' px.';
			}
			host.updateHtmlPreview();
			await host.saveNow();
			host.refreshLiveIndicators();
		});
	});
	host.track(widthEntry.row, widthEntry.setting, 'htmlContentWidth');

	host.renderToggleSetting(htmlCard, 'HTML Table of Contents', 'Include a searchable navigation panel linking to each note and its headings.', 'htmlShowToc', true);
	const tocGroup = host.group(htmlCard, s.htmlShowToc);
	host.renderToggleSetting(tocGroup, 'HTML Document Search', 'Show the document filter in the table of contents.', 'htmlShowSearch');
	host.groupHint(htmlCard, tocGroup, 'when HTML Table of Contents is enabled');

	host.renderToggleSetting(htmlCard, 'HTML Source Paths', 'Show each note’s vault path in the navigation and document header.', 'htmlShowPaths');
	host.renderToggleSetting(htmlCard, 'HTML Frontmatter Metadata', 'Show included frontmatter values as badges beneath each note title.', 'htmlShowMetadata');

	host.renderToggleSetting(htmlCard, 'HTML Export Footer', 'Show the export time, document count, and optional attribution at the bottom.', 'htmlShowFooter', true);
	const footerGroup = host.group(htmlCard, s.htmlShowFooter);
	const footerAttr = host.createSetting(footerGroup, 'HTML Footer Attribution', 'Optional name or short note shown in the HTML footer. Leave blank for no attribution.');
	footerAttr.setting.addText((text) => {
		text.setValue(s.htmlFooterText);
		text.setPlaceholder('e.g. Research team');
		text.onChange((value) => {
			s.htmlFooterText = value.slice(0, 200);
			host.scheduleSave();
		});
	});
	host.track(footerAttr.row, footerAttr.setting, 'htmlFooterText');
	host.groupHint(htmlCard, footerGroup, 'when HTML Export Footer is enabled');

	const previewRow = htmlCard.createDiv({ cls: 've-settings-row ve-settings-row--preview' });
	host.decorateSettingRow(previewRow, 'HTML Live Preview', 'Live preview of theme, accent, typography, and reading width.');
	previewRow.createDiv({ cls: 've-html-preview__label', text: 'Live preview · theme, accent, typography, and width' });
	const preview = previewRow.createDiv({ cls: 've-html-preview' });
	preview.setAttribute('aria-label', 'Preview of the standalone HTML appearance');
	const previewNav = preview.createDiv({ cls: 've-html-preview__nav' });
	previewNav.createSpan({ text: 'Table of contents' });
	previewNav.createSpan({ text: 'Sample note', cls: 've-html-preview__nav-item' });
	const previewDoc = preview.createDiv({ cls: 've-html-preview__document' });
	previewDoc.createEl('h4', { text: 'A note worth reading' });
	previewDoc.createDiv({ cls: 've-html-preview__meta', text: 'Projects / Sample.md  ·  status: draft' });
	previewDoc.createEl('p', { text: 'A quick preview of your chosen typography, reading width, and accent color.' });
	previewDoc.createSpan({ cls: 've-html-preview__link', text: 'Sample link' });
	previewDoc.createEl('blockquote', { text: 'Callouts use the selected accent color.' });
	host.updateHtmlPreview();

	const advCard = host.createCard(
		root,
		'Advanced',
		'Inject custom CSS rules into standalone HTML exports and tune UI yield frequency for large vaults.'
	);

	const cssEntry = host.createSetting(advCard, 'Custom HTML CSS', 'Extra CSS appended to the HTML export. Use to override the built-in theme (custom properties: --ve-bg, --ve-panel, --ve-text, --ve-accent…).');
	cssEntry.setting.addTextArea((area) => {
		area.setValue(s.customCss);
		area.setPlaceholder(':root { --ve-accent: #c0392b; }');
		area.inputEl.rows = 6;
		area.inputEl.addClass('ve-input-full');
		area.onChange((val) => {
			s.customCss = val;
			host.scheduleSave();
		});
	});
	host.track(cssEntry.row, cssEntry.setting, 'customCss');

	const expertDetails = advCard.createEl('details', { cls: 've-settings__expert' });
	expertDetails.open = true;
	expertDetails.createEl('summary', { text: 'Expert tuning — responsiveness and batching' });

	const yieldEntry = host.createSetting(expertDetails, 'Yield Every N Notes', 'Notes processed between two UI yields. Lower = more responsive UI and snappier cancel, slightly slower overall.');
	yieldEntry.setting.addText((text) => {
		text.setValue(String(s.yieldEvery));
		text.setPlaceholder('25');
		text.onChange((val) => {
			const n = parseInt(val, 10);
			s.yieldEvery = Number.isFinite(n) && n > 0 ? n : 25;
			host.scheduleSave();
		});
	});
	host.track(yieldEntry.row, yieldEntry.setting, 'yieldEvery');
}
