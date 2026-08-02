import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from "@nestjs/common";
import type { AuthUser } from "@rangxay/contracts";
import type { Request } from "express";
import { CurrentUser } from "../../common/decorators/current-user.js";
import { PermissionGuard, RequirePermission } from "../../common/guards/permission.guard.js";
import { AdminCatalogService } from "./admin-catalog.service.js";
import { AdminCouponsService } from "./admin-coupons.service.js";
import { AdminDashboardService } from "./admin-dashboard.service.js";
import { AdminOrdersService } from "./admin-orders.service.js";
import { AdminStaffService } from "./admin-staff.service.js";
import { AdminSubscriptionsService } from "./admin-subscriptions.service.js";
import { AuditService } from "./audit.service.js";

@Controller("admin")
@UseGuards(PermissionGuard)
export class AdminController {
  constructor(
    private readonly orders: AdminOrdersService,
    private readonly catalog: AdminCatalogService,
    private readonly coupons: AdminCouponsService,
    private readonly dashboard: AdminDashboardService,
    private readonly staff: AdminStaffService,
    private readonly subscriptions: AdminSubscriptionsService,
    private readonly audit: AuditService
  ) {}

  // ----- dashboard -----
  @Get("dashboard")
  @RequirePermission("dashboard.view")
  dashboardStats() {
    return this.dashboard.stats();
  }

  // ----- orders -----
  @Get("orders")
  @RequirePermission("orders.view")
  listOrders(@Query() query: unknown) {
    return this.orders.list(query);
  }

  @Get("orders/:number")
  @RequirePermission("orders.view")
  orderDetail(@Param("number") number: string) {
    return this.orders.detail(number);
  }

  @Post("orders/:number/fulfillments")
  @RequirePermission("orders.fulfill")
  fulfill(@Param("number") number: string, @Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.orders.fulfill(number, body, user, request);
  }

  @Post("orders/:number/refunds")
  @RequirePermission("orders.refund")
  refund(@Param("number") number: string, @Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.orders.refund(number, body, user, request);
  }

  @Post("orders/:number/cancel")
  @RequirePermission("orders.cancel")
  cancel(@Param("number") number: string, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.orders.cancel(number, user, request);
  }

  @Post("orders/:number/notes")
  @RequirePermission("orders.view")
  addNote(@Param("number") number: string, @Body() body: unknown, @CurrentUser() user: AuthUser) {
    return this.orders.addNote(number, body, user);
  }

  // ----- products & variants -----
  @Get("products")
  @RequirePermission("products.edit")
  listProducts() {
    return this.catalog.listProducts();
  }

  @Post("products")
  @RequirePermission("products.edit")
  createProduct(@Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.catalog.createProduct(body, user, request);
  }

  @Patch("products/:id")
  @RequirePermission("products.edit")
  updateProduct(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.catalog.updateProduct(id, body, user, request);
  }

  @Get("sku")
  @RequirePermission("products.edit")
  suggestSku(@Query("code") code: string, @Query("values") values: string) {
    return this.catalog.suggestSku(code ?? "", (values ?? "").split(",").filter(Boolean));
  }

  @Get("slug")
  @RequirePermission("products.edit")
  suggestSlug(@Query("name") name: string) {
    return this.catalog.suggestSlug(name ?? "");
  }

  // Price changes require the owner-only products.price permission.
  @Patch("variants/:id")
  @RequirePermission("products.price")
  updateVariant(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.catalog.updateVariant(id, body, user, request);
  }

  // ----- batches -----
  @Get("batches")
  @RequirePermission("batches.edit")
  listBatches() {
    return this.catalog.listBatches();
  }

  @Post("batches")
  @RequirePermission("batches.edit")
  createBatch(@Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.catalog.createBatch(body, user, request);
  }

  @Patch("allocations/:id")
  @RequirePermission("batches.edit")
  updateAllocation(@Param("id") id: string, @Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.catalog.updateAllocation(id, body, user, request);
  }

  @Post("batches/:id/deplete")
  @RequirePermission("batches.edit")
  depleteBatch(@Param("id") id: string, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.catalog.depleteBatch(id, user, request);
  }

  // ----- inventory -----
  @Get("inventory")
  @RequirePermission("batches.edit")
  inventory() {
    return this.catalog.inventory();
  }

  // ----- coupons -----
  @Get("coupons")
  @RequirePermission("coupons.edit")
  listCoupons() {
    return this.coupons.list();
  }

  @Post("coupons")
  @RequirePermission("coupons.edit")
  createCoupon(@Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.coupons.create(body, user, request);
  }

  @Patch("coupons/:id")
  @RequirePermission("coupons.edit")
  toggleCoupon(@Param("id") id: string, @Body() body: { isActive: boolean }, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.coupons.setActive(id, Boolean(body?.isActive), user, request);
  }

  // ----- subscriptions -----
  @Get("subscriptions")
  @RequirePermission("orders.view")
  listSubscriptions() {
    return this.subscriptions.list();
  }

  @Get("subscriptions/metrics")
  @RequirePermission("dashboard.view")
  subscriptionMetrics() {
    return this.subscriptions.metrics();
  }

  @Get("subscriptions/:id")
  @RequirePermission("orders.view")
  subscriptionDetail(@Param("id") id: string) {
    return this.subscriptions.detail(id);
  }

  @Post("subscriptions/:id/retry")
  @RequirePermission("orders.fulfill")
  retrySubscription(@Param("id") id: string) {
    return this.subscriptions.retry(id);
  }

  // ----- staff & audit (owner only) -----
  @Get("staff")
  @RequirePermission("staff.manage")
  listStaff() {
    return this.staff.list();
  }

  @Post("staff/role")
  @RequirePermission("staff.manage")
  setRole(@Body() body: unknown, @CurrentUser() user: AuthUser, @Req() request: Request) {
    return this.staff.setRole(body, user, request);
  }

  @Get("audit/:entityType/:entityId")
  @RequirePermission("audit.view")
  auditFor(@Param("entityType") entityType: string, @Param("entityId") entityId: string) {
    return this.audit.list(entityType, entityId);
  }
}
