import { describe, expect, it } from "vitest";
import { fakeDocumentStore } from "../testing/fakeDocuments.js";
import { fakePersonData } from "../testing/fakePersonData.js";
import { fakeUsers } from "../testing/fakeUsers.js";
import { createPersonDataService } from "./personDataService.js";

async function setup() {
  const users = fakeUsers();
  const person = await users.createOwner("friend@example.test");
  const data = fakePersonData(users);
  const store = fakeDocumentStore();
  const order: string[] = [];
  const realDelete = store.delete.bind(store);
  store.delete = async (key: string) => {
    order.push(`file ${key}`);
    return realDelete(key);
  };
  const service = createPersonDataService({ ...data, exists: (id) => (order.push("exists"), data.exists(id)), eraseRows: (id) => (order.push("erase rows"), data.eraseRows(id)) }, store);
  return { users, person, data, store, service, order };
}

describe("erasing one person (SET-08, SET-09)", () => {
  it("[AC-SET-08.5] checks the person is there, then deletes their files, then every row and the person in one step", async () => {
    const { service, person, data, store, order, users } = await setup();
    data.documents.set(person.id, ["1/a", "1/b"]);
    store.files.set("1/a", { bytes: new Uint8Array([1]), contentType: "application/pdf" });
    store.files.set("1/b", { bytes: new Uint8Array([2]), contentType: "application/pdf" });
    expect(await service.deleteEverything(person.id)).toBe("deleted");
    expect(order).toEqual(["exists", "file 1/a", "file 1/b", "erase rows"]);
    expect([...store.files.keys()]).toEqual([]);
    expect(users.rows).toEqual([]);
  });

  it("[AC-SET-08.5] a person who is not there is 'not_found' and nothing is touched", async () => {
    const { service, order, store } = await setup();
    expect(await service.deleteEverything(999)).toBe("not_found");
    expect(order).toEqual(["exists"]);
    expect(store.files.size).toBe(0);
  });

  it("[AC-SET-08.5] if the file store fails, no row is deleted, and running it again finishes the job", async () => {
    const { service, person, data, store, users } = await setup();
    data.documents.set(person.id, ["1/a"]);
    store.files.set("1/a", { bytes: new Uint8Array([1]), contentType: "application/pdf" });
    store.failDeletes = true;
    await expect(service.deleteEverything(person.id)).rejects.toThrow("storage unavailable");
    expect(users.rows).toHaveLength(1);
    expect(data.documents.get(person.id)).toEqual(["1/a"]);
    expect(users.rows[0]!.status).toBe("active"); // still there and still able to sign in, to try again
    store.failDeletes = false;
    expect(await service.deleteEverything(person.id)).toBe("deleted");
    expect(users.rows).toEqual([]);
    expect(store.files.size).toBe(0);
  });

  it("[AC-SET-08.5] if the database step fails, the person is still there and a second try works", async () => {
    const { service, person, data, users } = await setup();
    data.failErase = true;
    await expect(service.deleteEverything(person.id)).rejects.toThrow("database unavailable");
    expect(users.rows).toHaveLength(1);
    data.failErase = false;
    expect(await service.deleteEverything(person.id)).toBe("deleted");
    expect(users.rows).toEqual([]);
  });

  it("[AC-SET-08.5] a file saved while the deletion was running is removed too", async () => {
    const { service, person, data, store, order } = await setup();
    data.lateKeys = ["1/late"];
    store.files.set("1/late", { bytes: new Uint8Array([3]), contentType: "application/pdf" });
    await service.deleteEverything(person.id);
    expect(order).toEqual(["exists", "erase rows", "file 1/late"]);
    expect(store.files.size).toBe(0);
  });

  it("[AC-SET-08.5] a file that is already gone is not an error", async () => {
    const { service, person, data } = await setup();
    data.documents.set(person.id, ["1/missing"]);
    expect(await service.deleteEverything(person.id)).toBe("deleted");
  });
});
