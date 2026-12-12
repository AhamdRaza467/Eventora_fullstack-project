import { Module } from '@nestjs/common';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { AdminController } from './admin.controller.js';
import { SuperAdminGuard } from './guards/super-admin.guard.js';

@Module({
  imports: [OrganizationsModule],
  controllers: [AdminController],
  providers: [SuperAdminGuard],
})
export class AdminModule {}
