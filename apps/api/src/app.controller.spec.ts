import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PrismaService } from './prisma/prisma.service.js';
import { ServiceUnavailableException } from '@nestjs/common';

describe('AppController', () => {
  async function createController(queryRaw: () => Promise<unknown>) {
    const app: TestingModule = await Test.createTestingModule({
      controllers: [AppController],
      providers: [
        AppService,
        { provide: PrismaService, useValue: { $queryRaw: queryRaw } },
      ],
    }).compile();

    return app.get<AppController>(AppController);
  }
  it('mengembalikan status ok saat database hidup', async () => {
    const controller = await createController(async () => [])
    
    expect(await controller.health()).toEqual({status: 'ok', database: 'up'});
  });

  it('melempar 503 saat database mati', async () => {
    const controller = await createController(async () => {
      throw new Error('Database mati')
    })

    await expect(controller.health()).rejects.toThrow(ServiceUnavailableException)
  });
});
