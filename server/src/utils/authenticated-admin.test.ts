import type { Response } from 'express';
import { describe, expect, it } from 'vitest';
import { UnauthenticatedError } from '#utils/application-error';
import { requireAuthenticatedAdmin, setAuthenticatedAdmin } from '#utils/authenticated-admin';

const response = () => ({ locals: {} }) as unknown as Response;
const ADMIN = { _id: { toString: () => '000000000000000000000001' }, email: 'owner@example.com' };

describe('authenticated admin', () => {
  it('hands the Admin the guard stored to the controller', () => {
    const res = response();

    setAuthenticatedAdmin(res, ADMIN);

    expect(requireAuthenticatedAdmin(res)).toBe(ADMIN);
  });

  it('fails closed with UNAUTHENTICATED when no guard accepted the request', () => {
    expect(() => requireAuthenticatedAdmin(response())).toThrow(UnauthenticatedError);
  });

  it('keeps each request’s Admin on that request’s response only', () => {
    const first = response();
    const second = response();

    setAuthenticatedAdmin(first, ADMIN);

    expect(() => requireAuthenticatedAdmin(second)).toThrow(UnauthenticatedError);
  });
});
