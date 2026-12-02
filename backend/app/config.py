"""Security settings for local development and HTTPS production deployments."""
import os
import secrets


def configure_security(app):
    environment = os.environ.get('APP_ENV', 'development').strip().lower()
    if environment not in {'development', 'production'}:
        raise RuntimeError('APP_ENV must be development or production.')
    production = environment == 'production'
    secret = os.environ.get('FLASK_SECRET_KEY', '').strip()
    if production and not secret:
        raise RuntimeError('Production requires a persistent FLASK_SECRET_KEY.')
    app.config.update(
        APP_ENV=environment,
        SECRET_KEY=secret or secrets.token_hex(32),
        SESSION_COOKIE_SECURE=production or os.environ.get('SESSION_COOKIE_SECURE', '').lower() == 'true',
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE='Lax',
    )
    if production:
        app.config['DEBUG'] = False

