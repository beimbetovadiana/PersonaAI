// Внешние сервисы в демо не подключены: до этих вызовов код не доходит.
export default class Unavailable { constructor() { throw new Error("В демо-версии недоступно"); } }
export const betaZodOutputFormat = () => { throw new Error("В демо-версии недоступно"); };
