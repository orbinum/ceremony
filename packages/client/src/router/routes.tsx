/**
 * Every path the page has: the ceremony at the root, the archive, and the receipt check (loaded
 * when visited, since it carries the signature checks); any other is "not found", and any render
 * failure the error page.
 */
import type { RouteObject } from "react-router";
import { Archive } from "../pages/archive";
import { NotFound, RouteError } from "../pages/error";
import { Home } from "../pages/home";

export const routes: RouteObject[] = [
  {
    errorElement: <RouteError />,
    children: [
      { path: "/", element: <Home /> },
      { path: "/archive", element: <Archive /> },
      {
        path: "/verify",
        lazy: async () => ({ Component: (await import("../pages/verify")).VerifyReceipt }),
      },
      { path: "*", element: <NotFound /> },
    ],
  },
];
