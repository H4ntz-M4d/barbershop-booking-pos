import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import request from 'supertest';

describe('CatalogService (e2e)', async () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  it('mengembalikan daftar layanan', async () => {
    const res = await request(app.getHttpServer())
      .get('/trpc/catalog.services.list')
      .query({ input: '{}' })
      .expect(200);

    expect(res.body.result.data.services).toBeInstanceOf(Array);
  });

  it('menampilkan error 400', async () => {
    const res = await request(app.getHttpServer())
    .get('/trpc/catalog.services.list')
    .query({input: '[]'})
    .expect(400)
  })

  afterEach(async () => {
    await app.close();
  });
});
