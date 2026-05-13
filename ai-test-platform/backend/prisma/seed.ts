import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash('password123', 12);

  const user = await prisma.user.upsert({
    where: { email: 'admin@aitest.com' },
    update: {},
    create: {
      email: 'admin@aitest.com',
      name: 'Admin User',
      passwordHash,
      role: 'admin',
    },
  });

  const project = await prisma.project.upsert({
    where: { id: 'seed-project-1' },
    update: {},
    create: {
      id: 'seed-project-1',
      name: 'Demo E-Commerce App',
      description: 'Sample project for testing the AI platform',
      baseUrl: 'https://demo.mystore.com',
      ownerId: user.id,
    },
  });

  await prisma.workflow.upsert({
    where: { id: 'seed-workflow-1' },
    update: {},
    create: {
      id: 'seed-workflow-1',
      name: 'User Login Flow',
      description: 'Login with valid and invalid credentials',
      type: 'login',
      projectId: project.id,
    },
  });

  await prisma.workflow.upsert({
    where: { id: 'seed-workflow-2' },
    update: {},
    create: {
      id: 'seed-workflow-2',
      name: 'Checkout Flow',
      description: 'Add to cart, checkout, payment',
      type: 'checkout',
      projectId: project.id,
    },
  });

  await prisma.environment.create({
    data: {
      name: 'staging',
      baseUrl: 'https://staging.mystore.com',
      variables: JSON.stringify({ USER_EMAIL: 'test@test.com', USER_PASSWORD: 'test123' }),
      projectId: project.id,
    },
  }).catch(() => {});

  console.log('Seed complete. Login: admin@aitest.com / password123');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
