import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { InstanceSetting } from '../entities/instance-setting.entity';
import { InstanceSettingsService } from './instance-settings.service';
import { InvalidKeyLogService } from './invalid-key-log.service';
import { InstanceSettingsController } from './instance-settings.controller';

/** Instance-wide settings and the invalid-key request log (#764, #769). */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([InstanceSetting])],
  controllers: [InstanceSettingsController],
  providers: [InstanceSettingsService, InvalidKeyLogService],
  exports: [InstanceSettingsService, InvalidKeyLogService],
})
export class InstanceSettingsModule {}
