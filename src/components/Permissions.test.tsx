import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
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

const pickAccess = async (user: string, service: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("user-select"), user);
  await events.selectOptions(screen.getByTestId("service-select"), service);
};

const upload = async (text: string) => {
  const file = new File([text], "config.json", { type: "application/json" });
  await userEvent.setup().upload(screen.getByTestId("import-input"), file);
};

describe("редактирование разрешений", () => {
  it("показывает все разрешения конфигурации", () => {
    renderApp();

    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Борис Каримов");
    expect(screen.getByTestId("permission-item-p3")).toHaveTextContent("Репозиторий");
  });

  it.each([
    ["Вера Лисицына", "Прямое разрешение"],
    ["Группа «Разработка»", "Группа «Разработка»"],
  ])("сразу показывает доступ после выдачи первого разрешения (%s)", async (recipient, source) => {
    renderApp();
    await pickAccess("Вера Лисицына", "Учёт");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    await grantLedger(recipient);

    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(screen.getByTestId("access-sources")).toHaveTextContent(source);
  });

  it("сообщает о повторной выдаче и не создаёт дубль", async () => {
    renderApp();
    const events = userEvent.setup();
    await events.selectOptions(screen.getByTestId("permission-subject-select"), "Анна Белова");
    await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
    await events.click(screen.getByTestId("permission-add"));

    expect(screen.getByTestId("permission-message")).toHaveTextContent("уже выдано");
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
  });

  it.each([
    ["p1", "Группа «Бухгалтерия»"],
    ["p2", "Прямое разрешение"],
  ])("после удаления %s сохраняет доступ через оставшийся источник", async (id, remaining) => {
    renderApp();
    await pickAccess("Анна Белова", "Учёт");
    const sources = () => within(screen.getByTestId("access-sources")).getAllByRole("listitem");
    expect(sources()).toHaveLength(2);
    await userEvent.setup().click(screen.getByTestId(`permission-remove-${id}`));

    expect(screen.queryByTestId(`permission-item-${id}`)).not.toBeInTheDocument();
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");
    expect(sources().map((item) => item.textContent)).toEqual([remaining]);
  });

  it.each([
    ["Борис Каримов", "p3", "Прямое разрешение"],
    ["Вера Лисицына", "p4", "Группа «Разработка»"],
  ])(
    "сразу скрывает источники при удалении последнего разрешения (%s)",
    async (user, id, source) => {
      renderApp();
      await pickAccess(user, "Репозиторий");
      expect(screen.getByTestId("access-sources")).toHaveTextContent(source);
      await userEvent.setup().click(screen.getByTestId(`permission-remove-${id}`));
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
    },
  );

  it("изменения переживают перезагрузку страницы", async () => {
    const first = renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p3"));
    first.unmount();
    renderApp();

    expect(screen.queryByTestId("permission-item-p3")).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(4);
  });
});

const grantLedger = async (recipient: string) => {
  const events = userEvent.setup();
  await events.selectOptions(screen.getByTestId("permission-subject-select"), recipient);
  await events.selectOptions(screen.getByTestId("permission-service-select"), "Учёт");
  await events.click(screen.getByTestId("permission-add"));
};

const exportedText = () => {
  const link = screen.getByRole<HTMLAnchorElement>("link", { name: "Экспортировать" });
  return decodeURIComponent(link.href.slice(link.href.indexOf(",") + 1));
};

describe("импорт конфигурации", () => {
  const imported = {
    ...seedConfig,
    permissions: [seedConfig.permissions[4]],
  };

  it("восстанавливает доступ из файла, экспортированного до выдачи разрешения", async () => {
    renderApp();
    const original = exportedText();
    await pickAccess("Вера Лисицына", "Учёт");
    await grantLedger("Вера Лисицына");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступ есть");

    await upload(original);
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
    expect(screen.queryByTestId("access-sources")).not.toBeInTheDocument();
  });

  it("заменяет все четыре списка пустыми", async () => {
    renderApp();
    const empty = { version: 1, users: [], groups: [], services: [], permissions: [] };
    await upload(JSON.stringify(empty));
    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(JSON.parse(exportedText())).toEqual(empty);
  });

  it("заменяет конфигурацию целиком и открывает её при следующем запуске", async () => {
    const first = renderApp();
    await upload(exportConfig(imported));
    await screen.findByTestId("import-status");

    const items = screen.getAllByTestId(/^permission-item-/);
    expect(items).toHaveLength(1);
    expect(within(items[0]).getByText(/Поддержка/)).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe(exportConfig(imported));
    first.unmount();
    renderApp();
    expect(JSON.parse(exportedText())).toEqual({ version: 1, ...imported });
  });

  it("позволяет проверять доступ в текущей вкладке при нехватке места", async () => {
    renderApp();
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Недостаточно места", "QuotaExceededError");
    });
    try {
      await upload(exportConfig(imported));
      await screen.findByTestId("import-status");
      await pickAccess("Анна Белова", "Учёт");
      expect(screen.getByTestId("access-result")).toHaveTextContent("Доступа нет");
      await pickAccess("Борис Каримов", "Почта");
      expect(screen.getByTestId("access-sources")).toHaveTextContent("Группа «Поддержка»");
    } finally {
      write.mockRestore();
    }
  });

  it("отвергает некорректный файл, показывает причину и не меняет конфигурацию", async () => {
    renderApp();
    const broken = JSON.parse(exportConfig(seedConfig));
    broken.permissions[0].serviceId = "vault";
    await upload(JSON.stringify(broken));

    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "permissions[0]: нет сервиса «vault»",
    );
    expect(screen.getAllByTestId(/^permission-item-/)).toHaveLength(seedConfig.permissions.length);
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it("не подставляет получателя из прежней конфигурации", async () => {
    renderApp();
    const withoutAnna = {
      ...seedConfig,
      users: seedConfig.users.filter((user) => user.id !== "anna"),
    };
    await upload(exportConfig(withoutAnna));
    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "permissions[0]: нет пользователя «anna»",
    );
  });

  it("показывает обе ошибки и сохраняет текущие и записанные данные без частичного импорта", async () => {
    const saved = exportConfig(imported);
    localStorage.setItem(STORAGE_KEY, saved);
    renderApp();
    const file = structuredClone(seedConfig);
    file.permissions[1].subject.id = "ghosts";
    file.permissions[2].serviceId = "vault";
    await upload(exportConfig(file));

    const errors = await screen.findByTestId("import-error");
    expect(errors).toHaveTextContent("permissions[1]: нет группы «ghosts»");
    expect(errors).toHaveTextContent("permissions[2]: нет сервиса «vault»");
    expect(JSON.parse(exportedText())).toEqual({ version: 1, ...imported });
    expect(localStorage.getItem(STORAGE_KEY)).toBe(saved);
  });

  it("после ошибки следующий корректный файл принимается и сообщение об ошибке уходит", async () => {
    renderApp();
    await upload("{oops");
    expect(await screen.findByTestId("import-error")).toHaveTextContent(
      "Файл не разбирается как JSON",
    );
    await upload(exportConfig(imported));

    expect(await screen.findByTestId("import-status")).toHaveTextContent("Конфигурация заменена");
    expect(screen.queryByTestId("import-error")).not.toBeInTheDocument();
  });
});

describe("экспорт конфигурации", () => {
  it("отдаёт текущую конфигурацию для скачивания в формате файла импорта", async () => {
    renderApp();
    await userEvent.setup().click(screen.getByTestId("permission-remove-p5"));

    const href = screen.getByTestId("export-link").getAttribute("href") ?? "";
    const expected = {
      ...seedConfig,
      permissions: seedConfig.permissions.slice(0, 4),
    };
    expect(decodeURIComponent(href)).toBe(
      `data:application/json;charset=utf-8,${exportConfig(expected)}`,
    );
    expect(screen.getByTestId("export-link")).toHaveAttribute(
      "download",
      "access-policy-config.json",
    );
  });
});
