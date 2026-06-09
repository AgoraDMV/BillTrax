-- Runs once when MySQL container is first initialised.
-- Creates app database + test database, grants the app user access to both.

CREATE DATABASE IF NOT EXISTS billtrax CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE DATABASE IF NOT EXISTS billtrax_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- The MYSQL_USER created by the official image only gets access to MYSQL_DATABASE.
-- Grant it access to the test database too.
GRANT ALL PRIVILEGES ON billtrax.* TO 'billtrax'@'%';
GRANT ALL PRIVILEGES ON billtrax_test.* TO 'billtrax'@'%';
FLUSH PRIVILEGES;
