-- ============================================================================
-- University Online Voting System (UniVote CSE)
-- Sample University Seed Data
-- ============================================================================
-- Placeholder hashes are upgraded to real bcrypt hashes on server startup.
-- ============================================================================

USE univote_db;

-- 1. Seed Users (1 Verified Admin + 3 Sample Students)
INSERT INTO users (id, student_id, full_name, email, department, password_hash, role, is_verified)
VALUES
    (1, 'ADMIN-001', 'Dr. Farhana Rahman', 'admin@univote.edu', 'Computer Science & Engineering', '$2b$10$SEEDPLACEHOLDERHASH00000000000000000000000000000000000', 'admin', TRUE),
    (2, 'CSE-2023-001', 'Arafat Hossain', 'arafat@univote.edu', 'Computer Science & Engineering', '$2b$10$SEEDPLACEHOLDERHASH00000000000000000000000000000000000', 'voter', TRUE),
    (3, 'CSE-2023-002', 'Nusrat Jahan', 'nusrat@univote.edu', 'Computer Science & Engineering', '$2b$10$SEEDPLACEHOLDERHASH00000000000000000000000000000000000', 'voter', TRUE),
    (4, 'EEE-2023-014', 'Tanvir Ahmed', 'tanvir@univote.edu', 'Electrical & Electronic Engineering', '$2b$10$SEEDPLACEHOLDERHASH00000000000000000000000000000000000', 'voter', FALSE);

-- 2. Seed Active Student Council Election
INSERT INTO elections (id, title, description, starts_at, ends_at, status, results_published)
VALUES (
    1,
    'Student Council General Election 2026',
    'Annual campus-wide election to select the executive leadership of the University Student Council for the 2026–2027 academic session.',
    DATE_SUB(NOW(), INTERVAL 1 DAY),
    DATE_ADD(NOW(), INTERVAL 7 DAY),
    'active',
    FALSE
);

-- 3. Seed Election Positions (3 Positions)
INSERT INTO positions (id, election_id, title, display_order)
VALUES
    (1, 1, 'President', 1),
    (2, 1, 'Vice President', 2),
    (3, 1, 'General Secretary', 3);

-- 4. Seed Candidates (3 for President, 3 for Vice President, 2 for General Secretary)
INSERT INTO candidates (id, election_id, position_id, full_name, student_id, academic_level, department, slogan, manifesto, photo_url)
VALUES
    (
        1, 1, 1,
        'Mehedi Hasan Rafi',
        'CSE-2022-018',
        '4th Year B.Sc.',
        'Computer Science & Engineering',
        'Transparent Governance, Stronger Labs, Smarter Campus.',
        '1. Establish a 24/7 innovation and robotics lab open to all departments.\n2. Publish monthly Student Council budget breakdowns on the campus portal.\n3. Expand campus Wi-Fi coverage across hostels and central study halls.\n4. Launch an alumni mentorship bridge for final-year students.',
        '/images/candidates/candidate-1.svg'
    ),
    (
        2, 1, 1,
        'Sabrina Karim',
        'BBA-2022-041',
        '4th Year BBA',
        'Business Administration',
        'Every Voice Heard, Every Student Empowered.',
        '1. Increase emergency student welfare and counseling grants.\n2. Introduce extended library hours during midterm and final exam weeks.\n3. Create an inter-departmental student venture fund.\n4. Improve campus shuttle bus scheduling based on class hours.',
        '/images/candidates/candidate-2.svg'
    ),
    (
        3, 1, 1,
        'Tariqul Islam',
        'EEE-2022-009',
        '4th Year B.Sc.',
        'Electrical & Electronic Engineering',
        'Action Over Promises — Building Campus Excellence.',
        '1. Upgrade central auditorium AV systems and solar power backup.\n2. Negotiate academic software and research database licenses.\n3. Host annual inter-university technical and cultural festivals.\n4. Strengthen student representation on academic grievance panels.',
        '/images/candidates/candidate-3.svg'
    ),
    (
        4, 1, 2,
        'Nadia Sultana',
        'SWE-2023-012',
        '3rd Year B.Sc.',
        'Software Engineering',
        'Inclusive Clubs, Modern Academics, Unified Campus.',
        '1. Digitize student club approvals and event room bookings.\n2. Guarantee fair funding distribution across technical and cultural clubs.\n3. Host monthly open town halls between deans and class representatives.',
        '/images/candidates/candidate-4.svg'
    ),
    (
        5, 1, 2,
        'Rashedul Alam',
        'CE-2023-027',
        '3rd Year B.Sc.',
        'Civil Engineering',
        'Better Spaces, Safer Campus, Active Athletics.',
        '1. Renovate outdoor sports courts and modernize gymnasium equipment.\n2. Improve campus pedestrian lighting and covered walkways.\n3. Establish peer-tutoring circles for first-year foundational courses.',
        '/images/candidates/candidate-5.svg'
    ),
    (
        6, 1, 2,
        'Farzana Yeasmin',
        'ECO-2023-019',
        '3rd Year B.A.',
        'Economics',
        'Accountable Leadership for Student Welfare.',
        '1. Audit cafeteria hygiene and introduce affordable student meal plans.\n2. Launch a textbook exchange bank to cut semester costs for students.\n3. Expand paid on-campus research and teaching assistantships.',
        '/images/candidates/candidate-6.svg'
    ),
    (
        7, 1, 3,
        'Imran Mahmud',
        'CSE-2023-033',
        '3rd Year B.Sc.',
        'Computer Science & Engineering',
        'Precision, Paperless Operations & Zero Bottlenecks.',
        '1. Automate Student Council meeting minutes and resolution tracking.\n2. Build a centralized volunteer credit portal for campus events.\n3. Deliver weekly newsletter digests summarizing council decisions.',
        '/images/candidates/candidate-7.svg'
    ),
    (
        8, 1, 3,
        'Tasnim Tabassum',
        'ENG-2023-008',
        '3rd Year B.A.',
        'English & Humanities',
        'Connecting Societies, Empowering Creativity.',
        '1. Standardize inter-club collaboration calendars to avoid event clashes.\n2. Create a student media and campus journalism fellowship.\n3. Streamline certificate issuance for extracurricular achievements.',
        '/images/candidates/candidate-8.svg'
    );

-- 5. Seed Initial Audit Log Entry
INSERT INTO audit_logs (user_id, action, details)
VALUES (1, 'ELECTION_CREATED', 'Initialized Student Council General Election 2026 with 3 positions and 8 candidates.');
