import z from 'zod';
import { publicProcedure, router } from '../trpc/trpc.js';
import { CatalogService } from './catalog.service.js';

export function createCatalogRouter(catalog: CatalogService) {
  return router({
    services: router({
      list: publicProcedure
        .input(z.object({}).strict())
        .query(() => catalog.listActiveServices()),
    }),
  });
}
