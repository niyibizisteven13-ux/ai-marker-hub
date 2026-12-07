import { prisma } from '../../db.js';
import type { McpOAuthStore } from './oauth.js';

const db = () => prisma as any;

/** PostgreSQL storage for the connector's sign-in. Single-use steps are conditional updates, so two requests cannot both win. */
export const prismaMcpStore: McpOAuthStore = {
  async createClient(c) { await db().mcpOAuthClient.create({ data: c }); },
  async getClient(id) { return db().mcpOAuthClient.findUnique({ where: { id } }); },
  async countClientsSince(d) { return db().mcpOAuthClient.count({ where: { createdAt: { gte: d } } }); },
  async saveRequest(r) { await db().mcpOAuthRequest.create({ data: r }); },
  async getRequest(id) { return db().mcpOAuthRequest.findUnique({ where: { id } }); },
  async getRequestByCodeHash(h) { return db().mcpOAuthRequest.findUnique({ where: { codeHash: h } }); },
  async updateRequest(id, p) { await db().mcpOAuthRequest.update({ where: { id }, data: p }); },
  async consumeCode(id) { return (await db().mcpOAuthRequest.updateMany({ where: { id, usedAt: null }, data: { usedAt: new Date() } })).count === 1; },
  async saveToken(t) { await db().mcpOAuthToken.create({ data: t }); },
  async getTokenByAccessHash(h) { return db().mcpOAuthToken.findUnique({ where: { accessHash: h } }); },
  async getTokenByRefreshHash(h) { return db().mcpOAuthToken.findUnique({ where: { refreshHash: h } }); },
  async rotateToken(id, expected, n) { return (await db().mcpOAuthToken.updateMany({ where: { id, refreshHash: expected, revokedAt: null }, data: n })).count === 1; },
  async revokeToken(id, userId) { return (await db().mcpOAuthToken.updateMany({ where: { id, ...(userId ? { userId } : {}), revokedAt: null }, data: { revokedAt: new Date() } })).count === 1; },
  async revokeAllForClient(userId, clientId) { await db().mcpOAuthToken.updateMany({ where: { userId, clientId, revokedAt: null }, data: { revokedAt: new Date() } }); },
  async listTokens(userId) { return db().mcpOAuthToken.findMany({ where: { userId, revokedAt: null }, orderBy: { createdAt: 'desc' }, take: 50 }); },
  async touchToken(id, at) { await db().mcpOAuthToken.update({ where: { id }, data: { lastUsedAt: at } }).catch(() => undefined); },
};
