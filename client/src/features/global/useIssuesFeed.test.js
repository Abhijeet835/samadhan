import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import { expect, it, vi } from 'vitest';

import api from '@/lib/api';
import { pickIssueText } from './localizeIssue';
import { useIssuesFeed } from './useIssuesFeed';

vi.mock('@/lib/api', () => ({ default: { get: vi.fn() } }));
vi.mock('react-i18next', () => ({ useTranslation: vi.fn() }));

it('keeps IDs and totals across UI language changes and honors an explicit content filter', async () => {
  const issues = [
    { _id: '1', title: 'Missing receipt' },
    { _id: '2', title: 'नाली जाम' },
    { _id: '3', title: 'No water', titleHi: 'पानी नहीं है' },
  ];
  api.get.mockResolvedValue({ data: { issues, pagination: { total: 3 } } });
  function Feed({ filters }) {
    const { i18n } = useTranslation();
    const { issues, pagination } = useIssuesFeed(filters);
    return JSON.stringify([pagination?.total, ...issues.map(row => [row._id, pickIssueText(row, i18n.language).title])]);
  }
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  const render = async (language, filters = {}) => {
    useTranslation.mockReturnValue({ i18n: { language } });
    await act(async () => root.render(createElement(Feed, { filters })));
    return JSON.parse(container.textContent);
  };
  try {
    expect(await render('en')).toEqual([3, ['1', 'Missing receipt'], ['2', 'नाली जाम'], ['3', 'No water']]);
    expect(await render('hi')).toEqual([3, ['1', 'Missing receipt'], ['2', 'नाली जाम'], ['3', 'पानी नहीं है']]);
    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get.mock.calls[0][0]).toBe('/issues');
    await render('hi', { lang: 'en', q: 'water' });
    expect(api.get.mock.calls[1][0]).toBe('/issues?lang=en&q=water');
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
