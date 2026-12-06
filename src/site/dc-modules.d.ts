// Design Component files, compiled by dcPlugin (see vite.config.ts).
declare module "*.dc.html?dc" {
  import type { Component } from "react";
  export const markup: string;
  export function createLogic(base: typeof Component): typeof Component;
}
