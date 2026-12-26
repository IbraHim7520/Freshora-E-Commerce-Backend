# Freshora — Backend

REST API and server application for **Freshora**, a MERN-stack grocery and e-commerce platform supporting authentication, product/category catalogs, multipart image uploads, order fulfillment, customer/role management, review moderation, and sales analytics.

## About

**Freshora — Backend** is the Node.js and Express API powering the Freshora storefront, user account portal, and role-based admin dashboard. It handles cookie-based sessions, MongoDB persistence, role-guarded administrative workflows, and aggregated order/revenue metrics.

## Tech Stack

* **Runtime & Framework:** Node.js, Express
* **Database & ODM:** MongoDB, Mongoose
* **Authentication & Security:** Cookie-based auth (`HttpOnly` cookies), CORS with credentials, role-based access control (`Customer` / `Admin`)
* **Uploads & Media:** Multipart form-data handling (e.g., Multer) and cloud image storage (e.g., Cloudinary)
* **Validation & Utilities:** Request validation, environment config (`dotenv`)

## Key Responsibilities

* **Auth & Accounts:** Login/registration, logout, password updates, and current-user session checks.
* **Categories:** List active/all categories, create categories (with unique `name` and `slug`), toggle `ACTIVE`/`INACTIVE` status, and delete categories.
* **Products:** Paginated product queries (`page`, `limit`), `multipart/form-data` creation with up to 5 images (`productImages`), partial updates, and deletion.
* **Orders:** Customer order placement/history, admin order listing, status transitions (`Pending`, `Processing`, `Shipped`, `Delivered`, `Cancelled`), and deletion.
* **Reviews:** Customer review creation/listing and admin moderation/deletion.
* **Users & Analytics:** Paginated user search, role switching (`Customer` / `Admin`), account deletion, and aggregated sales/revenue metrics.

## Expected API Routes

Aligned with the frontend client contract (returning `{ success, data, message }`):

* **Auth:** `POST /auth/logout`, `PATCH /auth/password`
* **Categories:** `GET /category/categories`, `POST /category/create`, `PATCH /category/update/:id`, `DELETE /category/:id`
* **Products:** `GET /product/get-all-products`, `POST /product/create`, `PATCH /product/updatep/:id`, `DELETE /product/delete-product/:id`
* **Reviews:** `GET /product/my-reviews`, `GET /product/reviews`, `DELETE /product/reviews/:id`
* **Orders:** `GET /orders/my-orders`, `GET /orders/all-orders`, `PATCH /orders/update-status/:id`, `DELETE /orders/delete-order/:id`
* **Users & Analytics:** `GET /users/all`, `PATCH /users/:id/role`, `DELETE /users/:id`, `GET /users/analytics`

## Project Structure

```text
src/
├── config/
│   └── db.js
├── controllers/
│   ├── auth.controller.js
│   ├── category.controller.js
│   ├── product.controller.js
│   ├── order.controller.js
│   └── user.controller.js
├── middleware/
│   ├── auth.middleware.js
│   ├── role.middleware.js
│   └── upload.middleware.js
├── models/
│   ├── User.js
│   ├── Category.js
│   ├── Product.js
│   ├── Order.js
│   └── Review.js
├── routes/
│   ├── auth.routes.js
│   ├── category.routes.js
│   ├── product.routes.js
│   ├── order.routes.js
│   └── user.routes.js
└── server.js
