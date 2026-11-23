import { PrismaClient } from '@prisma/client';
import { attachWriterEpochFence } from './writer-lease.js';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

export function getPrismaClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = attachWriterEpochFence(new PrismaClient());
  }

  return globalForPrisma.prisma;
}
