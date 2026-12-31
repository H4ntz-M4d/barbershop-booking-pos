import { CatalogService } from './catalog.service.js';
import { createCallerFactory } from '../trpc/trpc.js';
import { createCatalogRouter } from './catalog.router.js';

describe('catalog.services.list', () => {
  const services = [
    { id: 1, name: 'Haircut', price: 50000, durationMinutes: 30 },
  ];

  const catalog = {
    listActiveServices: async () => ({ services }),
  } as unknown as CatalogService;
  const caller = createCallerFactory(createCatalogRouter(catalog))({});

  it('mengembalikan daftar layanan', async () => {
    expect(await caller.services.list({})).toEqual({ services });
  });

  it('menolak field yang tidak dikenal', async () => {
    await expect(
      caller.services.list({asing: true} as never),
    ).rejects.toMatchObject({code: 'BAD_REQUEST'});
  });
});
