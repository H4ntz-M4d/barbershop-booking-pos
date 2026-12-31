import { INestApplication } from '@nestjs/common';
import { createAppRouter } from './trpc/app.router.js';
import { CatalogService } from './catalog/catalog.service.js';
import { createExpressMiddleware } from '@trpc/server/adapters/express';

export function configureApp(app: INestApplication) {
  const appRouter = createAppRouter({ catalog: app.get(CatalogService) });

  app.use('/trpc', createExpressMiddleware({ router: appRouter }));
}
