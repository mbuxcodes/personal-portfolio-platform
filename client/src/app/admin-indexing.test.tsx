import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PUBLIC_NAVIGATION } from '@/layouts';
import { startMockServer } from '@/data-access/mocks';
import { publicRoutes } from '@/routing/public-routes';
import { renderRoutes } from '@/test/render-routes';

startMockServer();

const robots = () => document.head.querySelector('meta[name="robots"]');

describe('the admin area is hidden (FR-AUTH-008)', () => {
  it.each(['/admin/sign-in', '/admin', '/admin/account'])(
    'asks search engines not to index or follow %s',
    async (path) => {
      renderRoutes(path, { session: path === '/admin/sign-in' ? 'signed-out' : 'signed-in' });
      await screen.findByRole('heading', { level: 1 });

      await waitFor(() => expect(robots()).toHaveAttribute('content', 'noindex, nofollow'));
    },
  );

  it('does not put the tag on the public pages', async () => {
    renderRoutes('/about');
    await screen.findByRole('heading', { level: 1, name: 'About' });

    expect(robots()).toBeNull();
  });

  it('removes the tag again when the visitor leaves the admin area', async () => {
    const { router } = renderRoutes('/admin/sign-in', { session: 'signed-out' });
    await screen.findByRole('heading', { level: 1, name: 'Sign in' });
    await waitFor(() => expect(robots()).not.toBeNull());

    await router.navigate('/about');
    await screen.findByRole('heading', { level: 1, name: 'About' });

    await waitFor(() => expect(robots()).toBeNull());
  });

  it('has no link to the admin area in the public navigation, the footer, or the public routes', async () => {
    for (const item of PUBLIC_NAVIGATION) {
      expect(item.to).not.toMatch(/admin/i);
    }
    expect(publicRoutes.map((route) => route.path)).not.toContainEqual(
      expect.stringMatching(/admin/i),
    );

    renderRoutes('/');
    await screen.findByRole('heading', { level: 1 });

    for (const link of screen.getAllByRole('link')) {
      expect(link.getAttribute('href') ?? '').not.toMatch(/admin/i);
    }
  });
});
