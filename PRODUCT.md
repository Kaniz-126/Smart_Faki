# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

React + Vite admin dashboard (plain CSS, React Router), Node.js/Express + MongoDB backend, Python/OpenCV face service, ESP32 terminal firmware. Decided by the user's project brief.

## Users

University attendance administrators (office staff, department admins) working on a laptop or desktop. They register students and their biometrics, watch attendance arrive live during class, correct records, and pull reports. Students never use the dashboard; they only touch the ESP32 terminal.

## Product Purpose

A local-network attendance system where a student is registered once (RFID card, fingerprint, face) and then marks attendance at a terminal with whichever method the admin enabled. The dashboard is where admins control the whole system. Success: attendance is correct, unduplicated, timestamped by the server, and visible in real time; history survives restarts.

## Positioning

Three independent verification methods (RFID, fingerprint on the sensor, face on the laptop webcam) plus optional multi-factor, running entirely on a local Wi-Fi network without internet.

## Operating Context

- Laptop acts as the server (backend, MongoDB, face service, dashboard) on the same router as the ESP32 terminal.
- Admins use the dashboard in an office or classroom during and after class sessions.
- University project: the result is also demonstrated at a viva and documented in a report.

## Capabilities and Constraints

- Statuses: Present, Late, Absent, Excused. Session-based attendance; duplicate prevention per student per session.
- Roles: superadmin, admin. Every manual change is audited.
- Biometric data (fingerprint templates, face embeddings) is never shown in the UI.
- Desktop-first; mobile must remain usable for viewing.
- UI language: English only.

## Brand Commitments

Generic name "Smart Attendance". No university name or logo.

## Evidence on Hand

No real student data yet. Do not fabricate statistics; dashboard numbers come from the backend only, with honest empty states until data exists.

## Product Principles

1. Truth over appearance: never show attendance as saved until the server confirms it.
2. Device and module health is always visible, never hidden.
3. Admin actions that change records are deliberate and traceable.
4. Fast scanning of today's state beats decoration.
