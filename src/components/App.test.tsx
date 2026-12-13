import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { exportConfig } from "../app/config-file";
import { seedConfig } from "../app/seed";
import { STORAGE_KEY } from "../app/storage";
import { App } from "./App";

const renderApp = () =>
  render(
    <MantineProvider>
      <App />
    </MantineProvider>,
  );

const pick = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

const sources = () =>
  within(screen.getByTestId("access-sources"))
    .getAllByRole("listitem")
    .map((item) => item.textContent);

describe("экран расчёта доступа", () => {
  it("предлагает завершить выбор, пока не указаны и сотрудник, и сервис", async () => {
    renderApp();

    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("user-select"), "Анна Белова");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    await events.selectOptions(screen.getByTestId("service-select"), "Учёт");
    expect(screen.getByTestId("access-sources")).toBeInTheDocument();
    await events.selectOptions(screen.getByTestId("user-select"), "Не выбран");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Выберите сотрудника и сервис");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("показывает доступ по прямому разрешению", async () => {
    renderApp();
    await pick("Борис Каримов", "Репозиторий");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Прямое разрешение");
  });

  it("показывает доступ по разрешению группы", async () => {
    renderApp();
    await pick("Вера Лисицына", "Репозиторий");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Разработка»");
  });

  it("показывает прямой и групповой источники вместе", async () => {
    renderApp();
    await pick("Анна Белова", "Учёт");

    expect(sources()).toEqual(["Прямое разрешение", "Группа «Бухгалтерия»"]);
  });

  it("называет обе группы в порядке разрешений на сервис", async () => {
    const config = structuredClone(seedConfig);
    config.users[0].groupIds = ["accounting", "support"];
    config.permissions = [
      { id: "p6", subject: { type: "group", id: "support" }, serviceId: "ledger" },
      { id: "p2", subject: { type: "group", id: "accounting" }, serviceId: "ledger" },
    ];
    localStorage.setItem(STORAGE_KEY, exportConfig(config));
    renderApp();
    await pick("Анна Белова", "Учёт");
    expect(sources()).toEqual(["Группа «Поддержка»", "Группа «Бухгалтерия»"]);
  });

  it("повторная проверка сохраняет результат, разрешения и состав групп", async () => {
    renderApp();
    const before = screen.getByTestId<HTMLAnchorElement>("export-link").href;
    await pick("Анна Белова", "Учёт");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    const initial = sources();
    await pick("Вера Лисицына", "Учёт");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    await pick("Анна Белова", "Учёт");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(sources()).toEqual(initial);
    expect(screen.getByTestId<HTMLAnchorElement>("export-link").href).toBe(before);
  });

  it("не даёт доступ по разрешениям другого сотрудника и чужой группы", async () => {
    renderApp();
    await pick("Вера Лисицына", "Учёт");

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });
});
