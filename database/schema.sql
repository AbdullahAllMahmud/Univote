-- ============================================================================
-- University Online Voting System (UniVote)
-- MySQL Database Schema
-- ============================================================================

CREATE DATABASE IF NOT EXISTS univote_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE univote_db;

SET FOREIGN_KEY_CHECKS = 0;

DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS ballot_choices;
DROP TABLE IF EXISTS voter_participation;
DROP TABLE IF EXISTS votes;
DROP TABLE IF EXISTS candidates;
DROP TABLE IF EXISTS positions;
DROP TABLE IF EXISTS elections;
DROP TABLE IF EXISTS users;

SET FOREIGN_KEY_CHECKS = 1;

-- ----------------------------------------------------------------------------
-- 1. Users (Voters & Election Administrators)
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    student_id VARCHAR(40) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    department VARCHAR(100) NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    profile_photo_url VARCHAR(500) NULL,
    role ENUM('voter', 'admin') NOT NULL DEFAULT 'voter',
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_users_role_verified (role, is_verified),
    INDEX idx_users_department (department)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 2. Elections
-- ----------------------------------------------------------------------------
CREATE TABLE elections (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(180) NOT NULL,
    description TEXT NULL,
    starts_at DATETIME NOT NULL,
    ends_at DATETIME NOT NULL,
    status ENUM('draft', 'active', 'closed') NOT NULL DEFAULT 'draft',
    results_published BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_elections_status_dates (status, starts_at, ends_at)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 3. Positions (Ballot Races within an Election)
-- ----------------------------------------------------------------------------
CREATE TABLE positions (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    election_id INT UNSIGNED NOT NULL,
    title VARCHAR(120) NOT NULL,
    display_order INT NOT NULL DEFAULT 1,
    CONSTRAINT fk_positions_election
        FOREIGN KEY (election_id) REFERENCES elections(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    UNIQUE KEY unique_position_per_election (election_id, title),
    INDEX idx_positions_order (election_id, display_order)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 4. Candidates
-- ----------------------------------------------------------------------------
CREATE TABLE candidates (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    election_id INT UNSIGNED NOT NULL,
    position_id INT UNSIGNED NOT NULL,
    full_name VARCHAR(120) NOT NULL,
    student_id VARCHAR(40) NULL,
    academic_level VARCHAR(80) NULL,
    department VARCHAR(100) NOT NULL,
    slogan VARCHAR(220) NULL,
    manifesto TEXT NOT NULL,
    photo_url VARCHAR(500) NULL,
    CONSTRAINT fk_candidates_election
        FOREIGN KEY (election_id) REFERENCES elections(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT fk_candidates_position
        FOREIGN KEY (position_id) REFERENCES positions(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    INDEX idx_candidates_election_position (election_id, position_id)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 5. Voter Participation (Tracks who voted without storing candidate choices)
-- ----------------------------------------------------------------------------
CREATE TABLE voter_participation (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    election_id INT UNSIGNED NOT NULL,
    voter_id INT UNSIGNED NOT NULL,
    receipt_hash VARCHAR(64) NOT NULL,
    cast_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_participation_election
        FOREIGN KEY (election_id) REFERENCES elections(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT fk_participation_voter
        FOREIGN KEY (voter_id) REFERENCES users(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    UNIQUE KEY unique_participation (election_id, voter_id),
    INDEX idx_participation_receipt_hash (receipt_hash)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 6. Anonymized Ballot Choices (No voter_id stored for strict ballot secrecy)
-- ----------------------------------------------------------------------------
CREATE TABLE ballot_choices (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    election_id INT UNSIGNED NOT NULL,
    position_id INT UNSIGNED NOT NULL,
    candidate_id INT UNSIGNED NOT NULL,
    cast_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_choices_election
        FOREIGN KEY (election_id) REFERENCES elections(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT fk_choices_position
        FOREIGN KEY (position_id) REFERENCES positions(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    CONSTRAINT fk_choices_candidate
        FOREIGN KEY (candidate_id) REFERENCES candidates(id)
        ON DELETE CASCADE
        ON UPDATE CASCADE,
    INDEX idx_choices_election_candidate (election_id, candidate_id)
) ENGINE=InnoDB;

-- ----------------------------------------------------------------------------
-- 7. Audit Logs (Never records candidate selection for voter anonymity)
-- ----------------------------------------------------------------------------
CREATE TABLE audit_logs (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NULL,
    action VARCHAR(100) NOT NULL,
    details TEXT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_audit_user
        FOREIGN KEY (user_id) REFERENCES users(id)
        ON DELETE SET NULL
        ON UPDATE CASCADE,
    INDEX idx_audit_action_created (action, created_at)
) ENGINE=InnoDB;
