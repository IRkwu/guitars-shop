const profileRoutes = Object.freeze({
  root: "/profile",
  userData: "/profile/user-data",
  address: "/profile/address",
  orders: "/profile/orders",
  orderDetail: "/profile/orders/:orderId",
  shipments: "/profile/shipments",
  wishlist: "/profile/wishlist",
  reviews: "/profile/reviews",
  drafts: "/profile/drafts",
  customOrders: "/profile/orders_guitarcustom",
});

const adminRoutes = Object.freeze({
  root: "/admin",
  users: "/admin/users",
  guitars: "/admin/guitars",
  guitarNew: "/admin/guitars/new",
  guitarEdit: "/admin/guitars/:code/edit",
  guitarDraft: "/admin/guitars/drafts/:revisionId",
  orders: "/admin/orders",
  customOrders: "/admin/orders_guitarcustom",
  shipments: "/admin/shipments",
  components: "/admin/components",
  componentNew: "/admin/components/new",
  componentEdit: "/admin/components/:resourceKind/:code/edit",
  componentDraft: "/admin/components/drafts/:revisionId",
});

export const routes = Object.freeze({
  home: "/",
  catalog: "/catalog",
  cart: "/cart",
  guitarDetail: "/guitars/:guitarCode",
  register: "/register",
  login: "/login",
  checkout: "/checkout",
  orderConfirmation: "/checkout/confirmation/:orderId",
  customizer: "/customizer",
  legacyCustomizer: "/custom",
  profile: profileRoutes,
  admin: adminRoutes,
});

const childPath = (parentPath, path) => path.slice(parentPath.length + 1);

export const routeBuilders = Object.freeze({
  guitarDetail: (code) => `/guitars/${encodeURIComponent(String(code))}`,
  orderConfirmation: (orderId) =>
    `/checkout/confirmation/${encodeURIComponent(String(orderId))}`,
  orderDetail: (orderId) =>
    `${routes.profile.orders}/${encodeURIComponent(String(orderId))}`,
  profile: (section = "user-data") => `${routes.profile.root}/${section}`,
  admin: (section = "users") => `${routes.admin.root}/${section}`,
});

export const routeSegments = Object.freeze({
  profile: Object.freeze({
    root: routes.profile.root.slice(1),
    userData: childPath(routes.profile.root, routes.profile.userData),
    address: childPath(routes.profile.root, routes.profile.address),
    orders: childPath(routes.profile.root, routes.profile.orders),
    orderDetail: childPath(routes.profile.root, routes.profile.orderDetail),
    shipments: childPath(routes.profile.root, routes.profile.shipments),
    wishlist: childPath(routes.profile.root, routes.profile.wishlist),
    reviews: childPath(routes.profile.root, routes.profile.reviews),
    drafts: childPath(routes.profile.root, routes.profile.drafts),
    customOrders: childPath(routes.profile.root, routes.profile.customOrders),
  }),
  admin: Object.freeze({
    root: routes.admin.root.slice(1),
    users: childPath(routes.admin.root, routes.admin.users),
    guitars: childPath(routes.admin.root, routes.admin.guitars),
    guitarNew: childPath(routes.admin.root, routes.admin.guitarNew),
    guitarEdit: childPath(routes.admin.root, routes.admin.guitarEdit),
    guitarDraft: childPath(routes.admin.root, routes.admin.guitarDraft),
    orders: childPath(routes.admin.root, routes.admin.orders),
    customOrders: childPath(routes.admin.root, routes.admin.customOrders),
    shipments: childPath(routes.admin.root, routes.admin.shipments),
    components: childPath(routes.admin.root, routes.admin.components),
    componentNew: childPath(routes.admin.root, routes.admin.componentNew),
    componentEdit: childPath(routes.admin.root, routes.admin.componentEdit),
    componentDraft: childPath(routes.admin.root, routes.admin.componentDraft),
  }),
});
