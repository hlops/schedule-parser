import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App.svelte';
import { DEFAULT_TAB, TABS } from './tabs';

/** Заглушка API: вьюхи при монтировании сразу ходят за данными. */
const stubApi = () => {
	const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
		const url = String(input);
		const body = url.includes('/api/dashboard')
			? { jobs: { jobs: {} }, models: {} }
			: { pages: [], total: 0 };

		return new Response(JSON.stringify(body), {
			status: 200,
			headers: { 'Content-Type': 'application/json' }
		});
	});

	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
};

const tabLabels = () =>
	screen.getAllByRole('tab').map((tab) => tab.textContent?.trim());

/** Текст активной панели — по нему проверяем, какой маршрут отрисован */
const panelText = () => screen.getByRole('tabpanel').textContent ?? '';

const tabByName = (name: string, selected?: boolean) =>
	screen.getByRole('tab', { name, selected });

const tabById = (id: (typeof TABS)[number]['id']) => {
	const tab = TABS.find((item) => item.id === id);
	if (!tab) throw new Error(`Tab not found: ${id}`);
	return tab;
};

/**
 * Роутер резолвит маршрут асинхронно: таб подсвечивается раньше, чем панель
 * успевает отрисоваться, поэтому ждём и активный таб, и содержимое панели.
 */
const expectRoute = async (label: string, pathname: string) => {
	await screen.findByRole('tab', { name: label, selected: true });
	await waitFor(() => expect(panelText()).toContain(label));
	expect(window.location.pathname).toBe(pathname);
};

describe('App', () => {
	// URL — источник истины для активной вкладки, поэтому каждый тест начинается с корня
	beforeEach(() => {
		window.history.replaceState(null, '', '/');
		stubApi();
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('рендерит все табы из TABS', () => {
		render(App);

		expect(tabLabels()).toEqual(TABS.map((tab) => tab.label));
	});

	// Ожидание берём из DEFAULT_TAB: таб по умолчанию меняют довольно часто,
	// и тест должен проверять связку «корень ведёт на его URL + открыта его панель»
	it('корень редиректит на вкладку из DEFAULT_TAB', async () => {
		render(App);
		const { label, path } = tabById(DEFAULT_TAB);

		await expectRoute(label, path);
	});

	it('переключает маршрут и панель по клику на таб', async () => {
		render(App);
		const defaultTab = tabById(DEFAULT_TAB);
		const imagesTab = tabById('images');
		await screen.findByRole('tab', { name: defaultTab.label, selected: true });

		await fireEvent.click(tabByName(imagesTab.label));
		await expectRoute(imagesTab.label, imagesTab.path);

		await fireEvent.click(tabByName(defaultTab.label));
		await expectRoute(defaultTab.label, defaultTab.path);
	});

	it('открывает вкладку по прямому адресу', async () => {
		const imagesTab = tabById('images');
		window.history.replaceState(null, '', imagesTab.path);
		render(App);

		await expectRoute(imagesTab.label, imagesTab.path);
	});

	it('показывает заглушку для неизвестного адреса', async () => {
		window.history.replaceState(null, '', '/unknown');
		render(App);

		await screen.findByText('Страница не найдена');
		expect(panelText()).toContain('Страница не найдена');
	});
});
