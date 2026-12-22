'use strict';

const express = require("express");
const authController = require("../controllers/auth.controller");

const router = express.Router();

router.post("/login", authController.login);
router.post("/register", authController.register);
router.get("/me", authController.me);
router.put("/me", authController.updateMe);
router.post("/logout", authController.logout);
router.get("/users", authController.listUsers);
router.post("/users/:id/approve", authController.approveUser);
router.post("/users/:id/reject", authController.rejectUser);
router.put("/users/:id", authController.updateUser);
router.delete("/users/:id", authController.deleteUser);

module.exports = router;
