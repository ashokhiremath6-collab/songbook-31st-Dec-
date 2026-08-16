#!/bin/bash
set -e

# Install any new dependencies
npm install

# Apply database schema changes non-interactively
npm run db:push -- --force
