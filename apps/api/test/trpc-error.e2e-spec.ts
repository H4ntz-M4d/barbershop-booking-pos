import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CatalogService } from '../src/catalog/catalog.service.js';
import { configureApp } from '../src/app.setup.js';
import request from 'supertest';
import { DomainError } from '../src/common/domain-error.js';

describe('Kontrak error tRPC (e2e)', () => {
  let app: INestApplication<App>;
  let errorFromService: Error;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(CatalogService)
      .useValue({
        listActiveServices: async () => {
          throw errorFromService;
        },
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  function called(input: string) {
    return request(app.getHttpServer())
      .get('/trpc/catalog.services.list')
      .query({ input });
  }

  it('Memberi reason VALIDATION_ERROR untuk input yang salah', async () => {
    const res = await called('{"asing":true}').expect(400);
    expect(res.body.error.data.reason).toBe('VALIDATION_ERROR');
  });

  it('Meneruskan reason dari DomainError', async () => {
    errorFromService = new DomainError('SLOT_UNAVAILABLE');
    const res = await called('{}').expect(409);
    expect(res.body.error.data.reason).toBe('SLOT_UNAVAILABLE');
  });

  it('Detail error tak terduga tidak bocor', async () => {
    const secret = 'rahasia: uuidnya ini loh ...';
    errorFromService = new Error(secret);
    const res = await called('{}').expect(500);
    expect(res.body.error.data.reason).toBeNull();
    expect(JSON.stringify(res.body)).not.toContain(secret);
  });
});
