import { ForbiddenException } from "@nestjs/common";
import { can, type Role } from "../auth/roles";

export const KIND_LOCKED = "Сделать сервер рабочей станцией может только администратор: на серверы действуют особые правила доступа";
export const DEVICE_LOCKED = "Компьютер защищён правилами доступа (сервер, запрос согласия или запрет файлов): перенести или удалить его может только администратор";
export const RESTORE_LOCKED =
  "Этот компьютер раньше был защищён правилами доступа другого клиента: вернуть его к новому клиенту может только администратор";
export const FILE_BAN_LOCKED =
  "Сейчас передача файлов на этот компьютер запрещена, а у выбранного клиента разрешена: добавить его туда может только администратор";
export const ORGANIZATION_LOCKED =
  "У клиента свои правила доступа или защищённые компьютеры (серверы, запрос согласия, запрет файлов): удалить его может только администратор";

/** Обойти правила правкой ПК или клиента нельзя: такие действия — только с правом менять правила. */
export function requirePolicies(actor: { readonly role: Role }, touchesPolicy: boolean, message: string): void {
  if (touchesPolicy && !can(actor.role, "manage-policies")) throw new ForbiddenException(message);
}
