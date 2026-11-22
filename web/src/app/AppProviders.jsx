import { RouterProvider } from "react-router-dom";
import { AuthProvider } from "../features/auth/context/AuthContext.jsx";
import { CartProvider } from "../features/cart/context/CartContext.jsx";
import { WishlistProvider } from "../features/wishlist/hooks/useWishlist.js";
import ErrorBoundary from "../shared/ui/ErrorBoundary.jsx";
import LoadingScreen from "../shared/ui/LoadingScreen.jsx";
import ToastProvider from "../shared/ui/ToastProvider.jsx";
import { router } from "./router.jsx";

export default function AppProviders() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ToastProvider>
          <WishlistProvider>
            <CartProvider>
              <RouterProvider router={router} fallbackElement={<LoadingScreen />} />
            </CartProvider>
          </WishlistProvider>
        </ToastProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
