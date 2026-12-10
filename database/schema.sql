-- =====================================================================
--  Drop of Life — Database Schema
--  Based on the ER diagram
--  MySQL 8.0
-- =====================================================================
--  Each table is annotated with the ER entity/relationship it implements.
--  1:M relationships  -> foreign key on the M side
--  M:N relationships  -> junction table (ReceivesNotif, Matches)
--  USER specialization (disjoint) -> USER table + one table per subtype
-- =====================================================================

DROP DATABASE IF EXISTS drop_of_life;
CREATE DATABASE drop_of_life CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE drop_of_life;
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- BloodBank  (bank_id, name, bank_type, location{latitude, longitude})
-- ---------------------------------------------------------------------
CREATE TABLE blood_bank (
  bank_id      VARCHAR(20)  NOT NULL,
  name         VARCHAR(150) NOT NULL,
  bank_type    ENUM('central','branch') NOT NULL DEFAULT 'branch',
  latitude     DECIMAL(9,6) NULL,
  longitude    DECIMAL(9,6) NULL,
  PRIMARY KEY (bank_id)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Hospital  (license_no, name, location{latitude, longitude})
-- ---------------------------------------------------------------------
CREATE TABLE hospital (
  license_no   VARCHAR(30)  NOT NULL,
  name         VARCHAR(150) NOT NULL,
  latitude     DECIMAL(9,6) NULL,
  longitude    DECIMAL(9,6) NULL,
  PRIMARY KEY (license_no)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- USER  (national_id, full_name, email, password_hash, phone)
-- user_type: donor, bank staff or hospital staff (disjoint)
-- ---------------------------------------------------------------------
CREATE TABLE `user` (
  national_id    CHAR(10)     NOT NULL,
  full_name      VARCHAR(120) NOT NULL,
  email          VARCHAR(150) NOT NULL,
  password_hash  VARCHAR(255) NOT NULL,          -- bcrypt
  phone          CHAR(10)     NOT NULL,
  user_type      ENUM('donor','bank_staff','hospital_staff') NOT NULL,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (national_id),
  UNIQUE KEY uq_user_email (email),
  CONSTRAINT chk_user_id    CHECK (national_id REGEXP '^[0-9]{10}$'),
  CONSTRAINT chk_user_phone CHECK (phone REGEXP '^05[0-9]{8}$')
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- DONOR  (gender, date_of_birth, blood_type, location, last_donation_date, points)
-- eligibility_status is derived (VIEW donor_eligibility)
-- ---------------------------------------------------------------------
CREATE TABLE donor (
  national_id         CHAR(10) NOT NULL,
  gender              ENUM('male','female') NOT NULL,
  date_of_birth       DATE     NOT NULL,
  blood_type          ENUM('A+','A-','B+','B-','AB+','AB-','O+','O-') NOT NULL,
  latitude            DECIMAL(9,6) NULL,
  longitude           DECIMAL(9,6) NULL,
  last_donation_date  DATE NULL,
  points              INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (national_id),
  CONSTRAINT fk_donor_user FOREIGN KEY (national_id) REFERENCES `user`(national_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- BankStaff  +  Employs (BloodBank 1 : M BankStaff)
-- ---------------------------------------------------------------------
CREATE TABLE bank_staff (
  national_id  CHAR(10)    NOT NULL,
  bank_id      VARCHAR(20) NOT NULL,
  PRIMARY KEY (national_id),
  CONSTRAINT fk_bankstaff_user FOREIGN KEY (national_id) REFERENCES `user`(national_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_bankstaff_bank FOREIGN KEY (bank_id) REFERENCES blood_bank(bank_id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- HospitalStaff  +  Employs (Hospital 1 : M HospitalStaff)
-- ---------------------------------------------------------------------
CREATE TABLE hospital_staff (
  national_id  CHAR(10)    NOT NULL,
  license_no   VARCHAR(30) NOT NULL,
  PRIMARY KEY (national_id),
  CONSTRAINT fk_hospstaff_user FOREIGN KEY (national_id) REFERENCES `user`(national_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_hospstaff_hospital FOREIGN KEY (license_no) REFERENCES hospital(license_no)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Appointment (appointment_id, appt_date, appt_time, status)
--  + Books (DONOR 1 : M Appointment)
--  + Hosts (BloodBank 1 : M Appointment)
-- ---------------------------------------------------------------------
CREATE TABLE appointment (
  appointment_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  appt_date       DATE NOT NULL,
  appt_time       TIME NOT NULL,
  status          ENUM('waiting','donated','no_show','cancelled') NOT NULL DEFAULT 'waiting',
  donor_id        CHAR(10)    NOT NULL,   -- Books
  bank_id         VARCHAR(20) NOT NULL,   -- Hosts
  PRIMARY KEY (appointment_id),
  UNIQUE KEY uq_appt_slot (bank_id, appt_date, appt_time, donor_id),
  CONSTRAINT fk_appt_donor FOREIGN KEY (donor_id) REFERENCES donor(national_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_appt_bank FOREIGN KEY (bank_id) REFERENCES blood_bank(bank_id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Patient (patient_id, full_name, blood_type, medical_record_no)
--  + Admits (Hospital 1 : M Patient)
-- ---------------------------------------------------------------------
CREATE TABLE patient (
  patient_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  full_name          VARCHAR(120) NOT NULL,
  blood_type         ENUM('A+','A-','B+','B-','AB+','AB-','O+','O-') NOT NULL,
  medical_record_no  VARCHAR(20)  NOT NULL,
  license_no         VARCHAR(30)  NOT NULL,   -- Admits
  PRIMARY KEY (patient_id),
  UNIQUE KEY uq_patient_mrn (license_no, medical_record_no),  -- MRN unique per hospital
  CONSTRAINT fk_patient_hospital FOREIGN KEY (license_no) REFERENCES hospital(license_no)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Transfusion (transfusion_id, transfused_at)
--  + Receives (Patient 1 : M Transfusion)
-- ---------------------------------------------------------------------
CREATE TABLE transfusion (
  transfusion_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  transfused_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  patient_id      INT UNSIGNED NOT NULL,   -- Receives
  PRIMARY KEY (transfusion_id),
  CONSTRAINT fk_transfusion_patient FOREIGN KEY (patient_id) REFERENCES patient(patient_id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- BloodUnit (unit_id, blood_type, donation_date, expiry_date, status)
--  + Stores  (BloodBank 1 : M BloodUnit)
--  + Donates (DONOR     1 : M BloodUnit)
--  + UsedIn  (BloodUnit M : 1 Transfusion)
-- ---------------------------------------------------------------------
CREATE TABLE blood_unit (
  unit_id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  blood_type      ENUM('A+','A-','B+','B-','AB+','AB-','O+','O-') NOT NULL,
  donation_date   DATE NOT NULL,
  expiry_date     DATE NOT NULL,           -- donation_date + 42 days (RBC)
  status          ENUM('available','reserved','issued','expired','discarded') NOT NULL DEFAULT 'available',
  bank_id         VARCHAR(20) NOT NULL,    -- Stores
  donor_id        CHAR(10)    NULL,        -- Donates (NULL if no registered donor)
  transfusion_id  INT UNSIGNED NULL,       -- UsedIn (NULL until transfused)
  PRIMARY KEY (unit_id),
  KEY idx_unit_stock (bank_id, blood_type, status, expiry_date),
  CONSTRAINT chk_unit_dates CHECK (expiry_date > donation_date),
  CONSTRAINT fk_unit_bank FOREIGN KEY (bank_id) REFERENCES blood_bank(bank_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_unit_donor FOREIGN KEY (donor_id) REFERENCES donor(national_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_unit_transfusion FOREIGN KEY (transfusion_id) REFERENCES transfusion(transfusion_id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- ShortagePrediction (prediction_id, blood_type, predicted_shortage_date, confidence_percentage)
--  + Generates (BloodBank 1 : M ShortagePrediction)
-- ---------------------------------------------------------------------
CREATE TABLE shortage_prediction (
  prediction_id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  blood_type               ENUM('A+','A-','B+','B-','AB+','AB-','O+','O-') NOT NULL,
  predicted_shortage_date  DATE NOT NULL,
  confidence_percentage    DECIMAL(5,2) NOT NULL,
  bank_id                  VARCHAR(20) NOT NULL,   -- Generates
  created_at               DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (prediction_id),
  CONSTRAINT chk_pred_conf CHECK (confidence_percentage BETWEEN 0 AND 100),
  CONSTRAINT fk_pred_bank FOREIGN KEY (bank_id) REFERENCES blood_bank(bank_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- BloodRequest (request_id, blood_type, units_requested, priority, request_date, status)
--  + Submits       (HospitalStaff 1 : M BloodRequest)
--  + RequestedFrom (BloodBank     1 : M BloodRequest)
--  + For           (BloodRequest  M : 1 Patient)
-- ---------------------------------------------------------------------
CREATE TABLE blood_request (
  request_id       INT UNSIGNED NOT NULL AUTO_INCREMENT,
  blood_type       ENUM('A+','A-','B+','B-','AB+','AB-','O+','O-') NOT NULL,
  units_requested  TINYINT UNSIGNED NOT NULL,
  priority         ENUM('urgent','very_urgent') NOT NULL,
  request_date     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  status           ENUM('sent','searching','donor_call','reserved','preparing','on_the_way',
                        'received','transfused','escalated','cancelled') NOT NULL DEFAULT 'sent',
  staff_id         CHAR(10)     NOT NULL,   -- Submits
  bank_id          VARCHAR(20)  NULL,       -- RequestedFrom (set after bank selection)
  patient_id       INT UNSIGNED NOT NULL,   -- For
  PRIMARY KEY (request_id),
  KEY idx_request_status (status, priority),
  CONSTRAINT chk_request_units CHECK (units_requested BETWEEN 1 AND 20),
  CONSTRAINT fk_request_staff FOREIGN KEY (staff_id) REFERENCES hospital_staff(national_id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_request_bank FOREIGN KEY (bank_id) REFERENCES blood_bank(bank_id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_request_patient FOREIGN KEY (patient_id) REFERENCES patient(patient_id)
    ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Notification (notification_id, channel, message, status)
--  + Sends (BloodBank 1 : M Notification)
-- ---------------------------------------------------------------------
CREATE TABLE notification (
  notification_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  channel          ENUM('sms','email','both') NOT NULL DEFAULT 'sms',
  message          TEXT NOT NULL,
  status           ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
  bank_id          VARCHAR(20) NOT NULL,   -- Sends
  call_id          INT UNSIGNED NULL,      -- Restock call wave (NULL for hospital requests)
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (notification_id),
  KEY idx_notif_call (call_id),
  CONSTRAINT fk_notif_bank FOREIGN KEY (bank_id) REFERENCES blood_bank(bank_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- RestockCall: restock call for a blood type (manual or automatic below safety level)
-- Each wave = one notification to the 10 nearest donors; needed = shortage at call time.
-- Expands with new waves until accepted donors reach needed (status = covered).
-- ---------------------------------------------------------------------
CREATE TABLE restock_call (
  call_id      INT UNSIGNED NOT NULL AUTO_INCREMENT,
  bank_id      VARCHAR(20) NOT NULL,
  blood_type   ENUM('A+','A-','B+','B-','AB+','AB-','O+','O-') NOT NULL,
  needed       TINYINT UNSIGNED NOT NULL,
  source       ENUM('manual','auto') NOT NULL DEFAULT 'manual',
  status       ENUM('active','covered') NOT NULL DEFAULT 'active',
  waves        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_wave_at DATETIME NULL,
  PRIMARY KEY (call_id),
  KEY idx_call_bank (bank_id, status),
  CONSTRAINT fk_call_bank FOREIGN KEY (bank_id) REFERENCES blood_bank(bank_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- ReceivesNotif (DONOR M : N Notification) + response
-- ---------------------------------------------------------------------
CREATE TABLE receives_notif (
  donor_id         CHAR(10)     NOT NULL,
  notification_id  INT UNSIGNED NOT NULL,
  response         ENUM('no_response','accepted','declined') NOT NULL DEFAULT 'no_response',
  PRIMARY KEY (donor_id, notification_id),
  CONSTRAINT fk_rn_donor FOREIGN KEY (donor_id) REFERENCES donor(national_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_rn_notification FOREIGN KEY (notification_id) REFERENCES notification(notification_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Matches (DONOR M : N BloodRequest) + match_score, distance_km
-- ---------------------------------------------------------------------
CREATE TABLE matches (
  donor_id     CHAR(10)     NOT NULL,
  request_id   INT UNSIGNED NOT NULL,
  match_score  DECIMAL(4,3) NOT NULL,
  distance_km  DECIMAL(6,2) NOT NULL,
  PRIMARY KEY (donor_id, request_id),
  CONSTRAINT chk_match_score CHECK (match_score BETWEEN 0 AND 1),
  CONSTRAINT fk_match_donor FOREIGN KEY (donor_id) REFERENCES donor(national_id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_match_request FOREIGN KEY (request_id) REFERENCES blood_request(request_id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- =====================================================================
-- eligibility_status (derived)
-- Eligible if aged 18-65 and 56 days (8 weeks) since last donation, or never donated
-- =====================================================================
CREATE VIEW donor_eligibility AS
SELECT d.national_id,
       TIMESTAMPDIFF(YEAR, d.date_of_birth, CURDATE()) AS age,
       d.last_donation_date,
       DATE_ADD(d.last_donation_date, INTERVAL 56 DAY)  AS next_eligible_date,
       CASE
         WHEN TIMESTAMPDIFF(YEAR, d.date_of_birth, CURDATE()) NOT BETWEEN 18 AND 65 THEN 'not_eligible'
         WHEN d.last_donation_date IS NULL
           OR d.last_donation_date <= DATE_SUB(CURDATE(), INTERVAL 56 DAY) THEN 'eligible'
         ELSE 'not_eligible'
       END AS eligibility_status
FROM donor d;
