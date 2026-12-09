// Kök modül. Faz ilerledikçe modules/ altındaki modüller buraya eklenir.
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuditModule } from './audit/audit.module.js';
import { DbModule } from './db/db.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { AuditLogModule } from './modules/audit/audit-log.module.js';
import { ActionsModule } from './modules/actions/actions.module.js';
import { ExternalApiModule } from './modules/external-api/external-api.module.js';
import { AutomationsModule } from './modules/automations/automations.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { DispatchModule } from './modules/dispatch/dispatch.module.js';
import { FillModule } from './modules/fill/fill.module.js';
import { GroupsModule } from './modules/groups/groups.module.js';
import { ImportsModule } from './modules/imports/imports.module.js';
import { IntegrationsModule } from './modules/integrations/integrations.module.js';
import { ManagersModule } from './modules/managers/managers.module.js';
import { MeModule } from './modules/me/me.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { MessagingModule } from './modules/messaging/messaging.module.js';
import { PeopleModule } from './modules/people/people.module.js';
import { PermissionsModule } from './modules/permissions/permissions.module.js';
import { PersonRolesModule } from './modules/person-roles/person-roles.module.js';
import { ReportsModule } from './modules/reports/reports.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { SchedulerModule } from './modules/scheduler/scheduler.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { SurveysModule } from './modules/surveys/surveys.module.js';
import { UnitsModule } from './modules/units/units.module.js';

@Module({
  imports: [
    // .env dosyasını okur, ConfigService'i her yerde kullanılabilir yapar.
    ConfigModule.forRoot({ isGlobal: true, cache: true }),
    DbModule,
    AuditModule,
    HealthModule,
    AuditLogModule,
    AuthModule,
    AutomationsModule,
    ExternalApiModule,
    ActionsModule,
    DispatchModule,
    FillModule,
    GroupsModule,
    ImportsModule,
    IntegrationsModule,
    ManagersModule,
    MeModule,
    NotificationsModule,
    MessagingModule,
    PeopleModule,
    PermissionsModule,
    PersonRolesModule,
    ReportsModule,
    DashboardModule,
    SchedulerModule,
    SettingsModule,
    SurveysModule,
    UnitsModule,
  ],
})
export class AppModule {}
