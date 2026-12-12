import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import bcrypt from 'bcrypt';
import { AppModule } from '../dist/app.module.js';
import { CheckinService } from '../dist/checkin/checkin.service.js';
import { EventCategory, EventStatus } from '../dist/events/events.enums.js';
import { EventsService } from '../dist/events/events.service.js';
import { OrdersService } from '../dist/orders/orders.service.js';
import { OrganizationsService } from '../dist/organizations/organizations.service.js';
import { PaymentsService } from '../dist/payments/payments.service.js';
import { SupportService } from '../dist/support/support.service.js';
import { UserStatus } from '../dist/users/users.enums.js';
import { UsersService } from '../dist/users/users.service.js';

const BCRYPT_ROUNDS = 12;

function requireEnv(name) {
  const val = process.env[name]?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return val;
}

async function ensureActiveUser(usersService, input) {
  const existing = await usersService.findByEmail(input.email);
  if (existing) {
    if (existing.status === UserStatus.PENDING_VERIFICATION) {
      await usersService.activatePendingUser(existing.id);
    }
    return existing;
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const created = await usersService.createPendingUser({
    name: input.name,
    email: input.email,
    passwordHash,
    rollNumber: input.rollNumber ?? null,
  });
  await usersService.activatePendingUser(created.id);
  return created;
}

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo seeding is disabled in production.');
  }

  const demoPassword = requireEnv('SEED_DEMO_PASSWORD');
  const passwordBytes = Buffer.byteLength(demoPassword, 'utf8');
  if (passwordBytes < 8 || passwordBytes > 72) {
    throw new Error('SEED_DEMO_PASSWORD must be between 8 and 72 UTF-8 bytes.');
  }

  const adminEmail =
    process.env.SEED_DEMO_ADMIN_EMAIL?.trim().toLowerCase() ||
    'demo.organizer@eventora.local';
  const customerEmail =
    process.env.SEED_DEMO_CUSTOMER_EMAIL?.trim().toLowerCase() ||
    'demo.customer@eventora.local';
  const scannerEmail =
    process.env.SEED_DEMO_SCANNER_EMAIL?.trim().toLowerCase() ||
    'demo.scanner@eventora.local';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });

  try {
    const usersService = app.get(UsersService);
    const organizationsService = app.get(OrganizationsService);
    const eventsService = app.get(EventsService);
    const ordersService = app.get(OrdersService);
    const paymentsService = app.get(PaymentsService);
    const checkinService = app.get(CheckinService);
    const supportService = app.get(SupportService);

    const organizer = await ensureActiveUser(usersService, {
      name: 'Demo Organizer',
      email: adminEmail,
      password: demoPassword,
    });
    const customer = await ensureActiveUser(usersService, {
      name: 'Demo Customer',
      email: customerEmail,
      password: demoPassword,
      rollNumber: 'BSCS-2026-101',
    });
    const scanner = await ensureActiveUser(usersService, {
      name: 'Demo Scanner',
      email: scannerEmail,
      password: demoPassword,
    });

    const orgSlug = 'eventora-campus-society';
    const myOrgs = await organizationsService.listMyOrganizations(
      organizer.id,
      1,
      50,
    );
    let org = myOrgs.items.find((item) => item.slug === orgSlug);
    if (!org) {
      org = await organizationsService.createOrganization(organizer.id, {
        name: 'Eventora Campus Society',
        slug: orgSlug,
        description:
          'Demo campus organization hosting workshops, tech talks, and hackathons.',
      });
    }

    const demoEventTitle = 'Eventora Campus Summit';
    const orgEvents = await eventsService.listOrgEvents(org.id, organizer.id, {
      page: 1,
      limit: 50,
    });
    let event = orgEvents.items.find((ev) => ev.title === demoEventTitle);
    let eventDetail = event
      ? await eventsService.getOrgEventDetails(org.id, event.id, organizer.id)
      : null;

    if (!eventDetail) {
      const startTime = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
      const endTime = new Date(Date.now() + 8 * 24 * 3600 * 1000).toISOString();
      const createdEvent = await eventsService.createDraftEvent(org.id, organizer.id, {
        title: demoEventTitle,
        category: EventCategory.TECHNOLOGY,
        description:
          'Demo published conference event for exploring checkout, QR tickets, scanning, reports, and support.',
        venue: 'Main Auditorium, Campus Center',
        startTime,
        endTime,
        capacity: 150,
      });

      await eventsService.createTicketType(
        org.id,
        createdEvent.id,
        organizer.id,
        {
          name: 'Standard Pass',
          pricePaisa: 150000,
          quantity: 100,
        },
      );
      await eventsService.createTicketType(
        org.id,
        createdEvent.id,
        organizer.id,
        {
          name: 'VIP Pass',
          pricePaisa: 350000,
          quantity: 50,
        },
      );

      if (createdEvent.status === EventStatus.DRAFT) {
        await eventsService.publishEvent(org.id, createdEvent.id, organizer.id);
      }

      eventDetail = await eventsService.getOrgEventDetails(
        org.id,
        createdEvent.id,
        organizer.id,
      );
    }

    const existingScanners = await checkinService.listEventScanners(
      org.id,
      eventDetail.id,
      organizer.id,
      { page: 1, limit: 50 },
    );
    const hasActiveScanner = existingScanners.items.some(
      (item) => item.user.id === scanner.id && item.status === 'ACTIVE',
    );
    if (!hasActiveScanner) {
      await checkinService.assignScanner(org.id, eventDetail.id, organizer.id, {
        email: scanner.email,
      });
    }

    const existingOrders = await ordersService.listMyOrders(customer.id, {
      eventId: eventDetail.id,
      page: 1,
      limit: 10,
    });
    let demoOrderId = existingOrders.items[0]?.id ?? null;

    if (!demoOrderId && eventDetail.ticketTypes[0]) {
      const { order } = await ordersService.createCheckoutOrder(customer.id, {
        eventId: eventDetail.id,
        ticketTypeId: eventDetail.ticketTypes[0].id,
        quantity: 2,
        attendees: [{ name: 'Demo Customer' }, { name: 'Demo Guest' }],
      });
      demoOrderId = order.id;

      const pay = await paymentsService.startPayment(customer.id, demoOrderId);
      await paymentsService.handleMockCallback({
        merchantRef: pay.redirect.fields.merchantRef,
        outcome: 'SUCCESSFUL',
        amountPaisa: Number(pay.redirect.fields.amountPaisa),
        currency: pay.redirect.fields.currency,
        sig: pay.redirect.fields.sig,
      });
    }

    const myConvs = await supportService.listMyConversations(customer.id, 1, 20);
    const hasOrgConv = myConvs.items.some((c) => c.organization.id === org.id);
    if (!hasOrgConv) {
      await supportService.startOrContinueConversation(customer.id, {
        organizationId: org.id,
        ...(demoOrderId ? { orderId: demoOrderId } : {}),
        message: 'Hello! Can you confirm gate opening times for attendees?',
      });
    }

    console.log(
      `Demo seed complete: org=${org.slug}, event=${eventDetail.title} (${eventDetail.id})`,
    );
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
