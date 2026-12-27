import { describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../app.js';

describe('Database readiness before a connection', () => {
  it('keeps liveness available and immediately rejects data traffic', async () => {
    const live = await request(app).get('/api/health').expect(200);
    expect(live.body.data.ready).toBe(false);
    for (const path of ['/api/health/ready', '/api/issues']) {
      const res = await request(app).get(path).expect(503);
      expect(res.body.error.code).toBe('DATABASE_UNAVAILABLE');
    }
  });
});
