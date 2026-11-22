import { createElement, lazy, Suspense } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";
import AdminRoute from "../features/auth/components/AdminRoute.jsx";
import ProtectedRoute from "../features/auth/components/ProtectedRoute.jsx";
import LoadingScreen from "../shared/ui/LoadingScreen.jsx";
import NotFoundPage from "../shared/ui/NotFoundPage.jsx";
import RouteErrorPage from "../shared/ui/RouteErrorPage.jsx";
import RootLayout from "./RootLayout.jsx";
import { routeSegments, routes } from "./routes.js";

const CatalogPage = lazy(() => import("../features/catalog/pages/CatalogPage.jsx"));
const HomePage = lazy(() => import("../features/home/pages/HomePage.jsx"));
const ProductDetailPage = lazy(() => import("../features/catalog/pages/ProductDetailPage.jsx"));
const CartPage = lazy(() => import("../features/cart/pages/CartPage.jsx"));
const RegisterUser = lazy(() => import("../pages/RegisterUser.jsx"));
const LoginPage = lazy(() => import("../pages/LoginPage.jsx"));
const CheckoutPage = lazy(() =>
  import("../features/checkout/pages/CheckoutPage.jsx")
);
const OrderConfirmationPage = lazy(() =>
  import("../features/checkout/pages/OrderConfirmationPage.jsx")
);
const CustomizerPage = lazy(() =>
  import("../features/customizer/pages/CustomizerPage.jsx")
);
const ProfilePage = lazy(() => import("../features/profile/pages/ProfilePage.jsx"));
const ProfileOverviewPage = lazy(() =>
  import("../features/profile/pages/ProfileOverviewPage.jsx")
);
const AddressesPage = lazy(() => import("../features/addresses/pages/AddressesPage.jsx"));
const OrdersPage = lazy(() => import("../features/orders/pages/OrdersPage.jsx"));
const OrderDetailPage = lazy(() =>
  import("../features/orders/pages/OrderDetailPage.jsx")
);
const ShipmentsPage = lazy(() =>
  import("../features/orders/pages/ShipmentsPage.jsx")
);
const WishlistPage = lazy(() => import("../features/wishlist/pages/WishlistPage.jsx"));
const ReviewsPage = lazy(() =>
  import("../features/reviews/pages/ReviewsPage.jsx")
);
const CustomBuildDraftsPage = lazy(() =>
  import("../features/profile/pages/CustomBuildDraftsPage.jsx")
);
const AdminPage = lazy(() => import("../features/admin/pages/AdminPage.jsx"));
const AdminIndexPage = lazy(() => import("../features/admin/pages/AdminIndexPage.jsx"));
const AdminUsersPage = lazy(() =>
  import("../features/admin/pages/AdminUsersPage.jsx")
);
const AdminOrdersPage = lazy(() =>
  import("../features/admin/pages/AdminOrdersPage.jsx")
);
const AdminCatalogInventoryPage = lazy(() =>
  import("../features/admin/catalog/pages/AdminCatalogInventoryPage.jsx")
);
const AdminCatalogEditorPage = lazy(() =>
  import("../features/admin/catalog/pages/AdminCatalogEditorPage.jsx")
);
const AdminUnavailablePage = lazy(() =>
  import("../features/admin/pages/AdminUnavailablePage.jsx")
);

const lazyElement = (LazyComponent, props) => (
  <Suspense fallback={<LoadingScreen />}>
    {createElement(LazyComponent, props)}
  </Suspense>
);

export const router = createBrowserRouter([
  {
    element: <RootLayout />,
    errorElement: <RouteErrorPage />,
    children: [
      {
        path: routes.home,
        element: lazyElement(HomePage),
        errorElement: <RouteErrorPage />,
      },
      {
        path: routes.catalog,
        element: lazyElement(CatalogPage),
        errorElement: <RouteErrorPage />,
      },
      {
        path: routes.cart,
        element: lazyElement(CartPage),
        errorElement: <RouteErrorPage />,
      },
      {
        path: routes.guitarDetail,
        element: lazyElement(ProductDetailPage),
        errorElement: <RouteErrorPage />,
      },
      {
        path: routes.register,
        element: lazyElement(RegisterUser),
        errorElement: <RouteErrorPage />,
      },
      {
        path: routes.login,
        element: lazyElement(LoginPage),
        errorElement: <RouteErrorPage />,
      },
      {
        path: routes.legacyCustomizer,
        element: <Navigate to={routes.customizer} replace />,
        errorElement: <RouteErrorPage />,
      },
      {
        path: routes.customizer,
        element: lazyElement(CustomizerPage),
        errorElement: <RouteErrorPage />,
      },
      {
        element: <ProtectedRoute />,
        errorElement: <RouteErrorPage />,
        children: [
          {
            path: routes.orderConfirmation.slice(1),
            element: lazyElement(OrderConfirmationPage),
            errorElement: <RouteErrorPage />,
          },
          {
            path: routes.checkout.slice(1),
            element: lazyElement(CheckoutPage),
            errorElement: <RouteErrorPage />,
          },
          {
            path: routeSegments.profile.root,
            element: lazyElement(ProfilePage),
            errorElement: <RouteErrorPage />,
            children: [
              {
                index: true,
                element: lazyElement(ProfileOverviewPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.userData,
                element: lazyElement(ProfileOverviewPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.address,
                element: lazyElement(AddressesPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.orders,
                element: lazyElement(OrdersPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.orderDetail,
                element: lazyElement(OrderDetailPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.shipments,
                element: lazyElement(ShipmentsPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.wishlist,
                element: lazyElement(WishlistPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.reviews,
                element: lazyElement(ReviewsPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.drafts,
                element: lazyElement(CustomBuildDraftsPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.profile.customOrders,
                element: <Navigate to={routes.profile.orders} replace />,
                errorElement: <RouteErrorPage />,
              },
            ],
          },
        ],
      },
      {
        element: <AdminRoute />,
        errorElement: <RouteErrorPage />,
        children: [
          {
            path: routeSegments.admin.root,
            element: lazyElement(AdminPage),
            errorElement: <RouteErrorPage />,
            children: [
              {
                index: true,
                element: lazyElement(AdminIndexPage),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.users,
                element: (
                  <AdminRoute permission="canManageUsers">
                    {lazyElement(AdminUsersPage)}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.orders,
                element: (
                  <AdminRoute permission="canManageCommerce">
                    {lazyElement(AdminOrdersPage)}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.guitars,
                element: (
                  <AdminRoute permission="canManageCatalog">
                    {lazyElement(AdminCatalogInventoryPage, { section: "guitars" })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.components,
                element: (
                  <AdminRoute permission="canManageCatalog">
                    {lazyElement(AdminCatalogInventoryPage, { section: "components" })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.guitarNew,
                element: (
                  <AdminRoute permission="canManageCatalog">
                    {lazyElement(AdminCatalogEditorPage, {
                      mode: "new",
                      section: "guitars",
                      resourceKind: "guitar",
                    })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.guitarEdit,
                element: (
                  <AdminRoute permission="canManageCatalog">
                    {lazyElement(AdminCatalogEditorPage, {
                      mode: "edit",
                      section: "guitars",
                      resourceKind: "guitar",
                    })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.guitarDraft,
                element: (
                  <AdminRoute permission="canManageCatalog">
                    {lazyElement(AdminCatalogEditorPage, {
                      mode: "draft",
                      section: "guitars",
                    })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.componentNew,
                element: (
                  <AdminRoute permission="canManageCatalog">
                    {lazyElement(AdminCatalogEditorPage, {
                      mode: "new",
                      section: "components",
                    })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.componentEdit,
                element: (
                  <AdminRoute permission="canManageCatalog">
                    {lazyElement(AdminCatalogEditorPage, {
                      mode: "edit",
                      section: "components",
                    })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.componentDraft,
                element: (
                  <AdminRoute permission="canManageCatalog">
                    {lazyElement(AdminCatalogEditorPage, {
                      mode: "draft",
                      section: "components",
                    })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.shipments,
                element: (
                  <AdminRoute permission="canManageCommerce">
                    {lazyElement(AdminUnavailablePage, { resource: "shipments" })}
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
              {
                path: routeSegments.admin.customOrders,
                element: (
                  <AdminRoute permission="canManageCommerce">
                    <Navigate to={routes.admin.orders} replace />
                  </AdminRoute>
                ),
                errorElement: <RouteErrorPage />,
              },
            ],
          },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
