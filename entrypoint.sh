#!/bin/bash

set -e

app_env=${1:-development}

dev_commands() {
    echo "Running development environment commands..."
    NODE_ENV=development npm install
    NODE_ENV=development npm start
}

prod_commands() {
    echo "Running production environment commands..."
    NODE_ENV=production npm install --omit=dev
    NODE_ENV=production npm start
}

if [ "$app_env" = "production" ] || [ "$app_env" = "prod" ] ; then
    echo "Production environment detected"
    prod_commands
else
    echo "Development environment detected"
    dev_commands
fi
