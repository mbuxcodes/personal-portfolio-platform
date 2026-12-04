import type { RequestHandler } from 'express';
import request from 'supertest';
import express from 'express';
import { describe, expect, it } from 'vitest';
import {
  ADMIN_GROUP_PATH,
  AUTH_GROUP_PATH,
  RENEWAL_PATH,
  RENEWAL_ROUTE,
  createRouteGroups,
} from './route-groups.js';

function createCheckedGroups() {
  const order: string[] = [];
  const mark =
    (name: string, outcome: 'pass' | 'refuse' = 'pass'): RequestHandler =>
    (_req, res, next) => {
      order.push(name);
      if (outcome === 'refuse') res.status(401).send('refused');
      else next();
    };
  return { order, mark };
}

describe('route groups', () => {
  it('builds the admin group with the session check first and the cross-site check second', async () => {
    const { order, mark } = createCheckedGroups();
    const groups = createRouteGroups({
      sessionGuard: mark('session'),
      crossSiteCheck: mark('cross-site'),
    });
    groups.adminRoutes.get('/late', (_req, res) => void res.send('ok'));
    const app = express().use(ADMIN_GROUP_PATH, groups.adminRoutes);

    await request(app).get(`${ADMIN_GROUP_PATH}/late`).expect(200);

    expect(order).toEqual(['session', 'cross-site']);
  });

  it('protects a route added to the admin group after creation, with nothing attached to it', async () => {
    const { order, mark } = createCheckedGroups();
    const groups = createRouteGroups({
      sessionGuard: mark('session', 'refuse'),
      crossSiteCheck: mark('cross-site'),
    });
    let reached = false;
    groups.adminRoutes.post('/added-later', (_req, res) => {
      reached = true;
      res.send('ok');
    });
    const app = express().use(ADMIN_GROUP_PATH, groups.adminRoutes);

    await request(app).post(`${ADMIN_GROUP_PATH}/added-later`).expect(401);

    expect(reached).toBe(false);
    expect(order).toEqual(['session']);
  });

  it('runs the checks for an address under the group that matches no route', async () => {
    const { order, mark } = createCheckedGroups();
    const groups = createRouteGroups({
      sessionGuard: mark('session', 'refuse'),
      crossSiteCheck: mark('cross-site'),
    });
    const app = express().use(ADMIN_GROUP_PATH, groups.adminRoutes);

    await request(app).delete(`${ADMIN_GROUP_PATH}/nothing/here`).expect(401);

    expect(order).toEqual(['session']);
  });

  it('leaves the auth group and the public group without checks', async () => {
    const { order, mark } = createCheckedGroups();
    const groups = createRouteGroups({
      sessionGuard: mark('session', 'refuse'),
      crossSiteCheck: mark('cross-site', 'refuse'),
    });
    groups.authRoutes.get('/open', (_req, res) => void res.send('auth'));
    groups.publicRoutes.get('/open', (_req, res) => void res.send('public'));
    const app = express()
      .use(AUTH_GROUP_PATH, groups.authRoutes)
      .use('/api/v1', groups.publicRoutes);

    await request(app).get(`${AUTH_GROUP_PATH}/open`).expect(200);
    await request(app).get('/api/v1/open').expect(200);

    expect(order).toEqual([]);
  });

  it('writes the renewal address in one place', () => {
    expect(RENEWAL_ROUTE).toBe('/refresh');
    expect(RENEWAL_PATH).toBe(`${AUTH_GROUP_PATH}${RENEWAL_ROUTE}`);
    expect(RENEWAL_PATH).toBe('/api/v1/auth/refresh');
  });
});
