import { INestApplication, Logger } from '@nestjs/common';
import { createAppRouter } from './trpc/app.router.js';
import { CatalogService } from './catalog/catalog.service.js';
import { createExpressMiddleware } from '@trpc/server/adapters/express';

const logger = new Logger('tRPC');

export function configureApp(app: INestApplication) {
  const appRouter = createAppRouter({ catalog: app.get(CatalogService) });

  app.use(
    '/trpc',
    createExpressMiddleware({
      router: appRouter,
      onError({ error, path }) {
        if (error.code === 'INTERNAL_SERVER_ERROR') {
          logger.error(`${path}: ${error.message}`, error.cause?.stack);
        }
      },
    }),
  );
}
