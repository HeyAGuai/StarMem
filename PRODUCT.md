# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Developers use the local board to review private project memories, a share queue, and model settings. Team admins and members use the same interface to manage projects, repositories, members, devices, conflicts, work items, integrations, and audit. The job is to find, check, and manage memories, not to market the product.

## Purpose

StarMem is an independent team project-memory system derived from Claude-Mem. It keeps a local memory store and an optional team server. Default language is Chinese, with English available.

## Constraints

Keep every route, label, form, handler, and existing fact. Do not invent metrics, quotes, or customers. Local data stays in `~/.starmem`. Secrets are never shown in the interface. The visual system, including color, was delegated on 2026-11-12 and is recorded in DESIGN.md.

## Stack

Existing Bun, React, and CSS application. The board is served at `http://127.0.0.1:37720` after `bun run build`.
