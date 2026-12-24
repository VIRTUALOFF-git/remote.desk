import { Global, Module } from "@nestjs/common";
import { APP_CONFIG, type AppConfig, enginePass } from "../config";
import { EnginePassClient } from "../devices/engine-sync/engine-pass-client";
import { ENGINE_FILE_POLICY, FilePolicyService } from "./file-policy.service";

/** Запрет файлов нужен и правилам (отправить после сохранения), и сеансам (отправить до подключения). */
@Global()
@Module({
  providers: [
    {
      provide: ENGINE_FILE_POLICY,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => {
        const engine = enginePass(config);
        return engine === null ? null : new EnginePassClient(engine);
      },
    },
    FilePolicyService,
  ],
  exports: [FilePolicyService],
})
export class FilePolicyModule {}
