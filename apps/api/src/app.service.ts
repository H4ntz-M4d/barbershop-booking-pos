import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service.js';

@Injectable()
export class AppService {
  constructor(
    private prismaService: PrismaService
  ) {}
  
  async getHealth() {
    try {
      await this.prismaService.$queryRaw`SELECT 1`;
      return {status: 'ok', database: 'up'}
    } catch {
      throw new ServiceUnavailableException({status: 'error', database: 'down'})
    };
  }
}
