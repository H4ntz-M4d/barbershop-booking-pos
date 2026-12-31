import { createCatalogRouter } from '../catalog/catalog.router.js';
import { CatalogService } from '../catalog/catalog.service.js';
import { router } from './trpc.js';

export function createAppRouter(services: { catalog: CatalogService }) {
  return router({
    catalog: createCatalogRouter(services.catalog),
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;
