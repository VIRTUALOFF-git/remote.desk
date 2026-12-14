/**
 * Проверка форм до отправки в сервис: сразу понятная подсказка вместо ошибки сервера.
 * Окончательно данные всё равно проверяет сервис.
 */
import { normalizeEngineId } from "./engineId";

export const MIN_PASSWORD = 10;
const LOGIN_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;

export function newDeviceProblem({ engineId, name, organizationId }: { engineId: string; name: string; organizationId: string }): string | null {
  if (!normalizeEngineId(engineId)) return "ID компьютера — от 8 до 12 цифр";
  if (!name.trim()) return "Введите имя компьютера";
  if (!organizationId) return "Выберите организацию";
  return null;
}

export function passwordProblem(password: string): string | null {
  return password.length < MIN_PASSWORD ? `Пароль — не короче ${MIN_PASSWORD} символов` : null;
}

export function newEngineerProblem({ login, name, password }: { login: string; name: string; password: string }): string | null {
  if (!LOGIN_PATTERN.test(login.trim())) return "Логин — от 3 до 32 латинских букв, цифр, точек, дефисов";
  if (!name.trim()) return "Введите имя инженера";
  return passwordProblem(password);
}
