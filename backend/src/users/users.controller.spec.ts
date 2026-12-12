import { UserStatus } from './users.enums.js';
import { UsersController } from './users.controller.js';
import { type UsersService } from './users.service.js';

describe('UsersController', () => {
  it('returns the standard { data } envelope for GET /users/me', async () => {
    const profile = {
      id: '550e8400-e29b-41d4-a716-446655440000',
      name: 'Ahmad',
      email: 'ahmad@example.com',
      rollNumber: 'BCS-123',
      status: UserStatus.ACTIVE,
      isSuperAdmin: false,
    };
    const getMeMock = vi.fn().mockResolvedValue(profile);
    const usersService = {
      getMe: getMeMock,
    } as unknown as UsersService;

    const controller = new UsersController(usersService);
    const result = await controller.getMe({
      id: profile.id,
      email: profile.email,
      isSuperAdmin: false,
    });

    expect(getMeMock).toHaveBeenCalledWith(profile.id);
    expect(result).toEqual({ data: profile });
  });
});
