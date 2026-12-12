import { type DataSource } from 'typeorm';
import { type EventsService } from '../events/events.service.js';
import { TicketStatus } from '../tickets/tickets.enums.js';
import { ReportsService } from './reports.service.js';

describe('ReportsService', () => {
  const orgId = '550e8400-e29b-41d4-a716-446655440000';
  const eventId = '660e8400-e29b-41d4-a716-446655440001';
  const adminId = '770e8400-e29b-41d4-a716-446655440002';

  let dataSource: { query: ReturnType<typeof vi.fn> };
  let eventsService: {
    verifyOrgAdminMembership: ReturnType<typeof vi.fn>;
    assertEventBelongsToOrg: ReturnType<typeof vi.fn>;
  };
  let service: ReportsService;

  beforeEach(() => {
    dataSource = { query: vi.fn() };
    eventsService = {
      verifyOrgAdminMembership: vi.fn().mockResolvedValue(undefined),
      assertEventBelongsToOrg: vi.fn().mockResolvedValue(undefined),
    };
    service = new ReportsService(
      dataSource as unknown as DataSource,
      eventsService as unknown as EventsService,
    );
  });

  it('computes event stats with exact attendance rate rounding and 0-division protection', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ revenue_paisa: '1500000' }])
      .mockResolvedValueOnce([
        { ticket_type_id: 'tt-1', name: 'General Admission', quantity: 200, sold: 100 },
      ])
      .mockResolvedValueOnce([{ checked_in: 65, valid_tickets: 95 }]);

    const stats = await service.getEventStats(orgId, eventId, adminId);
    expect(stats).toEqual({
      currency: 'PKR',
      revenuePaisa: 1500000,
      ticketsSold: 100,
      checkedIn: 65,
      validTickets: 95,
      attendanceRate: 68.42,
      byTicketType: [
        { ticketTypeId: 'tt-1', name: 'General Admission', quantity: 200, sold: 100 },
      ],
    });

    dataSource.query
      .mockResolvedValueOnce([{ revenue_paisa: '0' }])
      .mockResolvedValueOnce([{ ticket_type_id: 'tt-1', name: 'VIP', quantity: 10, sold: 2 }])
      .mockResolvedValueOnce([{ checked_in: 0, valid_tickets: 0 }]);

    const emptyStats = await service.getEventStats(orgId, eventId, adminId);
    expect(emptyStats.ticketsSold).toBe(2);
    expect(emptyStats.attendanceRate).toBe(0);
  });

  it('maps event buyers rows without purchaser email or CNIC', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ total: 1 }])
      .mockResolvedValueOnce([
        {
          ticket_id: 't-1',
          attendee_name: 'Ali Khan',
          ticket_type_name: 'VIP',
          purchaser_name: 'Sara Ahmed',
          status: TicketStatus.CHECKED_IN,
        },
      ]);

    const res = await service.listEventBuyers(orgId, eventId, adminId, {
      page: 1,
      limit: 20,
    });
    expect(res.items).toEqual([
      {
        ticketId: 't-1',
        attendeeName: 'Ali Khan',
        ticketTypeName: 'VIP',
        purchaserName: 'Sara Ahmed',
        status: TicketStatus.CHECKED_IN,
      },
    ]);
    expect(res.meta).toEqual({ page: 1, limit: 20, total: 1 });
  });
});
