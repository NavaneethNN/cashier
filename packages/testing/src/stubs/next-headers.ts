import { request } from "../request";

export const cookies = async () => ({
  get: (name: string) => {
    const value = request().cookies[name];
    return value === undefined ? undefined : { name, value };
  },
});

export const headers = async () => new Headers({ "x-forwarded-for": "203.0.113.7" });
