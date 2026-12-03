// ==========================================
// SMART SCHOOL MANAGER
// STUDENT MANAGEMENT SYSTEM v2.0
// ==========================================

const db = supabase.createClient(
    window.SUPABASE_CONFIG.URL,
    window.SUPABASE_CONFIG.KEY
);

const PASSPORT_BUCKET = "student-passports";
const MAX_PHOTO_SIZE = 2 * 1024 * 1024;
const ALLOWED_PHOTO_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp"
];

let currentUser = null;
let currentSchoolId = null;
let students = [];
let classes = [];
let academicSessions = [];
let showingArchived = false;
let currentProfile = null;

let registrationBusy = false;
let enrollmentBusy = false;
let profileBusy = false;

const $ = id => document.getElementById(id);


// ==========================================
// GENERAL FUNCTIONS
// ==========================================

function message(id, text, error = false) {
    const el = $(id);
    if (!el) return;

    el.textContent = text;
    el.style.color = error ? "#dc2626" : "#15803d";
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[char]);
}

function validatePhoto(file) {
    if (!file) return true;

    if (!ALLOWED_PHOTO_TYPES.includes(file.type)) {
        alert("Use JPG, PNG or WEBP photographs only.");
        return false;
    }

    if (file.size > MAX_PHOTO_SIZE) {
        alert("Passport photograph must not exceed 2MB.");
        return false;
    }

    return true;
}

function previewPhoto(inputId, previewId) {
    const input = $(inputId);
    const preview = $(previewId);

    if (!input || !preview) return;

    const file = input.files[0];

    if (!file) {
        preview.removeAttribute("src");
        preview.style.display = "none";
        return;
    }

    if (!validatePhoto(file)) {
        input.value = "";
        preview.removeAttribute("src");
        preview.style.display = "none";
        return;
    }

    if (preview.dataset.objectUrl) {
        URL.revokeObjectURL(preview.dataset.objectUrl);
    }

    const url = URL.createObjectURL(file);

    preview.dataset.objectUrl = url;
    preview.src = url;
    preview.style.display = "block";
}

function clearPhotoPreview(inputId, previewId) {
    const input = $(inputId);
    const preview = $(previewId);

    if (input) input.value = "";

    if (preview) {
        if (preview.dataset.objectUrl) {
            URL.revokeObjectURL(preview.dataset.objectUrl);
        }

        delete preview.dataset.objectUrl;
        preview.removeAttribute("src");
        preview.style.display = "none";
    }
}

function studentFullName(student) {
    return [
        student.first_name,
        student.middle_name,
        student.last_name
    ].filter(Boolean).join(" ");
}

function getClassLabel(item) {
    return item.class_name +
        (item.arm ? " " + item.arm : "");
}


// ==========================================
// PASSPORT MANAGEMENT
// ==========================================

async function uploadPassport(file, studentId) {
    if (!file) return null;

    if (!validatePhoto(file)) {
        throw new Error("Invalid passport photograph.");
    }

    const extension = file.type === "image/jpeg"
        ? "jpg"
        : file.type === "image/png"
            ? "png"
            : "webp";

    const path =
        `${currentSchoolId}/${studentId}.${extension}`;

    const { error } = await db.storage
        .from(PASSPORT_BUCKET)
        .upload(path, file, {
            upsert: true,
            contentType: file.type
        });

    if (error) throw error;

    return path;
}

async function getPassportUrl(path) {
    if (!path) return null;

    const cleanPath = path.replace(/^\/+/, "");

    const { data, error } = await db.storage
        .from(PASSPORT_BUCKET)
        .createSignedUrl(cleanPath, 3600);

    if (error) throw error;

    return data.signedUrl;
}

async function displayPassport(imageId, path) {
    const image = $(imageId);

    if (!image) return;

    image.removeAttribute("src");
    image.style.display = "none";

    if (!path) return;

    try {
        const url = await getPassportUrl(path);

        image.src = url;
        image.style.display = "block";

    } catch (error) {
        console.error("Passport loading error:", error);
    }
}


// ==========================================
// INITIALIZATION
// ==========================================

async function initializeStudents() {
    try {
        if (!window.SUPABASE_CONFIG) {
            throw new Error("Supabase configuration was not found.");
        }

        const { data: auth, error: authError } =
            await db.auth.getUser();

        if (authError || !auth.user) {
            alert("Please log in first.");
            return;
        }

        currentUser = auth.user;

        const { data: membership, error } = await db
            .from("school_memberships")
            .select("school_id, role")
            .eq("user_id", currentUser.id)
            .eq("role", "school_admin")
            .limit(1)
            .maybeSingle();

        if (error) throw error;

        if (!membership) {
            alert("School administrator access not found.");
            return;
        }

        currentSchoolId = membership.school_id;

        await loadClasses();
        await loadAcademicSessions();

        createExistingEnrollmentSection();
        createArchiveControls();

        await loadStudents();

        $("studentForm")?.addEventListener(
            "submit",
            registerStudent
        );

        $("studentSearch")?.addEventListener(
            "input",
            displayStudents
        );

        $("passportPhoto")?.addEventListener("change", () => {
            previewPhoto("passportPhoto", "passportPreview");
        });

        $("profilePassportPhoto")?.addEventListener("change", () => {
            previewPhoto(
                "profilePassportPhoto",
                "profilePassportPreview"
            );
        });

        $("profileForm")?.addEventListener(
            "submit",
            saveProfile
        );

        $("editProfileButton")?.addEventListener("click", () => {
            setProfileMode(true);
        });

        $("cancelEditButton")?.addEventListener("click", () => {
            if (currentProfile) {
                openProfile(currentProfile.id);
            } else {
                closeProfile();
            }
        });

    } catch (error) {
        console.error("Student initialization error:", error);

        alert(
            "Unable to initialize Student Management: " +
            error.message
        );
    }
}


// ==========================================
// LOAD CLASSES
// ==========================================

async function loadClasses() {
    const { data, error } = await db
        .from("classes")
        .select("id, class_name, arm")
        .eq("school_id", currentSchoolId)
        .order("class_name");

    if (error) throw error;

    classes = data || [];

    populateClassDropdown("classId");
    populateClassDropdown("profileClass");
}

function populateClassDropdown(elementId) {
    const select = $(elementId);

    if (!select) return;

    const previousValue = select.value;

    select.innerHTML =
        '<option value="">Select Class</option>';

    classes.forEach(item => {
        const option = document.createElement("option");

        option.value = item.id;
        option.textContent = getClassLabel(item);

        select.appendChild(option);
    });

    if (classes.some(item => item.id === previousValue)) {
        select.value = previousValue;
    }
}


// ==========================================
// ACADEMIC SESSIONS
// ==========================================

async function loadAcademicSessions() {
    const { data, error } = await db
        .from("academic_sessions")
        .select("id, session_name, is_active, start_date")
        .eq("school_id", currentSchoolId)
        .order("start_date", { ascending: false });

    if (error) throw error;

    academicSessions = data || [];

    populateAcademicSessionDropdown();
}

function populateAcademicSessionDropdown() {
    const select = $("existingAcademicSession");

    if (!select) return;

    const activeSession = academicSessions.find(
        session => session.is_active
    );

    select.innerHTML =
        '<option value="">Select Academic Session</option>';

    academicSessions.forEach(session => {
        const option = document.createElement("option");

        option.value = session.session_name;

        option.textContent = session.is_active
            ? session.session_name + " (Active)"
            : session.session_name;

        select.appendChild(option);
    });

    if (activeSession) {
        select.value = activeSession.session_name;
    }
}


// ==========================================
// EXISTING STUDENT ENROLMENT SECTION
// ==========================================

function createExistingEnrollmentSection() {
    const registeredSection =
        $("studentSearch")?.closest(".card");

    if (!registeredSection ||
        $("existingEnrollmentSection")) {
        return;
    }

    const section = document.createElement("section");

    section.id = "existingEnrollmentSection";
    section.className = "card";

    section.innerHTML = `
        <h2>Enrol Existing Student</h2>

        <p>
            Enrol a student already registered in the system
            into a class for an academic session and term.
        </p>

        <form id="existingEnrollmentForm">

            <div class="form-grid">

                <div class="form-group">
                    <label>Select Student</label>
                    <select id="existingStudentSelect" required>
                        <option value="">Select Student</option>
                    </select>
                </div>

                <div class="form-group">
                    <label>Select Class</label>
                    <select id="existingClassSelect" required>
                        <option value="">Select Class</option>
                    </select>
                </div>

                <div class="form-group">
                    <label>Academic Session</label>
                    <select id="existingAcademicSession" required>
                        <option value="">Select Academic Session</option>
                    </select>
                </div>

                <div class="form-group">
                    <label>Academic Term</label>
                    <select id="existingTerm" required>
                        <option value="">Select Term</option>
                        <option value="First Term">First Term</option>
                        <option value="Second Term">Second Term</option>
                        <option value="Third Term">Third Term</option>
                    </select>
                </div>

            </div>

            <button type="submit" id="existingEnrollButton">
                Enrol Student
            </button>

            <p id="existingEnrollmentMessage" class="message"></p>

        </form>
    `;

    registeredSection.parentElement.insertBefore(
        section,
        registeredSection
    );

    populateClassDropdown("existingClassSelect");
    populateAcademicSessionDropdown();

    $("existingEnrollmentForm").addEventListener(
        "submit",
        enrolExistingStudent
    );

    populateExistingStudentDropdown();
}

function populateExistingStudentDropdown() {
    const select = $("existingStudentSelect");

    if (!select) return;

    const previousValue = select.value;

    select.innerHTML =
        '<option value="">Select Student</option>';

    students
        .filter(student => !student.archived_at)
        .forEach(student => {
            const option = document.createElement("option");

            option.value = student.id;

            option.textContent =
                `${student.admission_number} - ${studentFullName(student)}`;

            select.appendChild(option);
        });

    if (students.some(
        student =>
            student.id === previousValue &&
            !student.archived_at
    )) {
        select.value = previousValue;
    }
}


// ==========================================
// ENROL EXISTING STUDENT
// ==========================================

async function enrolExistingStudent(event) {
    event.preventDefault();

    if (enrollmentBusy) return;

    const button = $("existingEnrollButton");

    try {
        enrollmentBusy = true;

        button.disabled = true;
        button.textContent = "Enrolling...";

        const studentId = $("existingStudentSelect").value;
        const classId = $("existingClassSelect").value;
        const session =
            $("existingAcademicSession").value.trim();
        const term = $("existingTerm").value;

        if (!studentId || !classId || !session || !term) {
            throw new Error(
                "Please complete all enrolment fields."
            );
        }

        const student = students.find(
            item => item.id === studentId
        );

        if (!student || student.archived_at) {
            throw new Error("Select a valid active student.");
        }

        if (!classes.some(item => item.id === classId)) {
            throw new Error("Select a valid class.");
        }

        const { data: existing, error: checkError } = await db
            .from("student_enrollments")
            .select("id")
            .eq("school_id", currentSchoolId)
            .eq("student_id", studentId)
            .eq("academic_session", session)
            .eq("term", term)
            .limit(1);

        if (checkError) throw checkError;

        if (existing?.length) {
            throw new Error(
                "This student is already enrolled for this session and term."
            );
        }

        const { error } = await db
            .from("student_enrollments")
            .insert({
                school_id: currentSchoolId,
                student_id: studentId,
                class_id: classId,
                academic_session: session,
                term: term
            });

        if (error) throw error;

        message(
            "existingEnrollmentMessage",
            "Student enrolled successfully."
        );

        $("existingEnrollmentForm").reset();

        populateAcademicSessionDropdown();

        await loadStudents();

    } catch (error) {
        console.error(error);

        message(
            "existingEnrollmentMessage",
            error.message,
            true
        );

    } finally {
        enrollmentBusy = false;

        button.disabled = false;
        button.textContent = "Enrol Student";
    }
}


// ==========================================
// CHECK DUPLICATE ADMISSION NUMBER
// ==========================================

async function checkAdmissionNumber(number, excludeId = null) {
    let query = db
        .from("students")
        .select("id")
        .eq("school_id", currentSchoolId)
        .eq("admission_number", number)
        .limit(1);

    if (excludeId) {
        query = query.neq("id", excludeId);
    }

    const { data, error } = await query;

    if (error) throw error;

    return data?.length > 0;
}


// ==========================================
// REGISTER NEW STUDENT
// ==========================================

async function registerStudent(event) {
    event.preventDefault();

    if (registrationBusy) return;

    const button = $("studentForm").querySelector(
        'button[type="submit"]'
    );

    try {
        registrationBusy = true;

        if (button) {
            button.disabled = true;
            button.textContent = "Registering...";
        }

        const file = $("passportPhoto")?.files[0];

        if (file && !validatePhoto(file)) {
            throw new Error("Invalid passport photograph.");
        }

        const classId = $("classId").value;
        const session = $("academicSession").value.trim();
        const term = $("term").value;

        if (!classId || !session || !term) {
            throw new Error(
                "Select a class, academic session and term."
            );
        }

        if (!classes.some(item => item.id === classId)) {
            throw new Error("The selected class is invalid.");
        }

        const studentData = {
            school_id: currentSchoolId,
            admission_number:
                $("admissionNumber").value.trim(),
            first_name: $("firstName").value.trim(),
            middle_name:
                $("middleName").value.trim() || null,
            last_name: $("lastName").value.trim(),
            gender: $("gender").value || null,
            date_of_birth:
                $("dateOfBirth").value || null,
            guardian_name:
                $("guardianName").value.trim() || null,
            guardian_phone:
                $("guardianPhone").value.trim() || null,
            home_address:
                $("homeAddress").value.trim() || null,
            archived_at: null
        };

        if (
            !studentData.admission_number ||
            !studentData.first_name ||
            !studentData.last_name
        ) {
            throw new Error(
                "Complete all required student details."
            );
        }

        const duplicate = await checkAdmissionNumber(
            studentData.admission_number
        );

        if (duplicate) {
            throw new Error(
                "This admission number already exists in your school."
            );
        }

        const { data: student, error } = await db
            .from("students")
            .insert(studentData)
            .select()
            .single();

        if (error) throw error;

        let passportPath = null;

        if (file) {
            passportPath = await uploadPassport(
                file,
                student.id
            );

            const { error: photoError } = await db
                .from("students")
                .update({ passport_url: passportPath })
                .eq("id", student.id)
                .eq("school_id", currentSchoolId);

            if (photoError) throw photoError;
        }

        const { error: enrollmentError } = await db
            .from("student_enrollments")
            .insert({
                school_id: currentSchoolId,
                student_id: student.id,
                class_id: classId,
                academic_session: session,
                term: term
            });

        if (enrollmentError) {
            throw new Error(
                "The student record was created, but enrolment failed. " +
                "Use the Enrol Existing Student section to complete enrolment. " +
                "Details: " + enrollmentError.message
            );
        }

        $("studentForm").reset();

        clearPhotoPreview(
            "passportPhoto",
            "passportPreview"
        );

        message(
            "studentMessage",
            "Student registered and enrolled successfully."
        );

        await loadStudents();

    } catch (error) {
        console.error("Registration error:", error);

        message(
            "studentMessage",
            error.message,
            true
        );

    } finally {
        registrationBusy = false;

        if (button) {
            button.disabled = false;
            button.textContent = "Register Student";
        }
    }
}


// ==========================================
// LOAD REGISTERED STUDENTS
// ==========================================

async function loadStudents() {
    const { data, error } = await db
        .from("students")
        .select("*")
        .eq("school_id", currentSchoolId)
        .order("created_at", { ascending: false });

    if (error) throw error;

    const studentRecords = data || [];

    const { data: enrollments, error: enrollmentError } =
        await db
            .from("student_enrollments")
            .select(
                "id, student_id, class_id, academic_session, term"
            )
            .eq("school_id", currentSchoolId);

    if (enrollmentError) throw enrollmentError;

    students = studentRecords.map(student => {
        const studentEnrollments = (enrollments || []).filter(
            item => item.student_id === student.id
        );

        // Prefer the most recent session known to the school.
        studentEnrollments.sort((a, b) => {
            const sessionA = academicSessions.findIndex(
                item => item.session_name === a.academic_session
            );

            const sessionB = academicSessions.findIndex(
                item => item.session_name === b.academic_session
            );

            if (sessionA !== sessionB) {
                return sessionA - sessionB;
            }

            const terms = [
                "First Term",
                "Second Term",
                "Third Term"
            ];

            return terms.indexOf(b.term) - terms.indexOf(a.term);
        });

        const enrollment =
            studentEnrollments[0] || null;

        const classItem = enrollment
            ? classes.find(
                item => item.id === enrollment.class_id
            )
            : null;

        return {
            ...student,

            enrollment_id: enrollment?.id || null,
            class_id: enrollment?.class_id || "",

            class_name: classItem
                ? classItem.class_name
                : "Not assigned",

            arm: classItem?.arm || "",

            academic_session:
                enrollment?.academic_session || "",

            term: enrollment?.term || ""
        };
    });

    displayStudents();
    populateExistingStudentDropdown();
}


// ==========================================
// ARCHIVE CONTROLS
// ==========================================

function createArchiveControls() {
    const list = $("studentList");

    if (!list) return;

    const container = list.parentElement;

    if (!container || $("archiveToggle")) return;

    const button = document.createElement("button");

    button.id = "archiveToggle";
    button.type = "button";
    button.textContent = "View Archived Students";

    button.style.margin = "10px 0";
    button.style.padding = "10px";

    button.addEventListener("click", () => {
        showingArchived = !showingArchived;

        button.textContent = showingArchived
            ? "View Active Students"
            : "View Archived Students";

        displayStudents();
    });

    container.insertBefore(button, list);
}


// ==========================================
// DISPLAY STUDENTS
// ==========================================

function displayStudents() {
    const list = $("studentList");

    if (!list) return;

    const search = (
        $("studentSearch")?.value || ""
    ).trim().toLowerCase();

    const filtered = students.filter(student => {
        const archived = !!student.archived_at;

        if (archived !== showingArchived) return false;

        const name = studentFullName(student).toLowerCase();

        return (
            name.includes(search) ||
            String(student.admission_number || "")
                .toLowerCase()
                .includes(search) ||
            String(student.class_name || "")
                .toLowerCase()
                .includes(search) ||
            String(student.arm || "")
                .toLowerCase()
                .includes(search)
        );
    });

    if (!filtered.length) {
        list.innerHTML = `
            <tr>
                <td colspan="4">
                    No ${showingArchived ? "archived" : "active"}
                    students found.
                </td>
            </tr>
        `;

        return;
    }

    list.innerHTML = filtered.map(student => {
        const id = escapeHTML(student.id);

        return `
            <tr>
                <td>
                    ${escapeHTML(student.admission_number)}
                </td>

                <td>
                    ${escapeHTML(studentFullName(student))}
                </td>

                <td>
                    ${escapeHTML(student.class_name)}
                    ${escapeHTML(student.arm)}
                </td>

                <td>
                    <button
                        type="button"
                        onclick="openProfile('${id}')">
                        View Profile
                    </button>

                    ${
                        showingArchived
                        ? `
                            <button
                                type="button"
                                onclick="restoreStudent('${id}')">
                                Restore
                            </button>
                        `
                        : `
                            <button
                                type="button"
                                onclick="archiveStudent('${id}')">
                                Archive
                            </button>
                        `
                    }
                </td>
            </tr>
        `;
    }).join("");
}


// ==========================================
// ARCHIVE STUDENT
// ==========================================

async function archiveStudent(studentId) {
    const student = students.find(
        item => item.id === studentId
    );

    if (!student) return;

    const confirmed = confirm(
        `Archive ${studentFullName(student)}?\n\n` +
        "The student's records will be preserved."
    );

    if (!confirmed) return;

    try {
        const { error } = await db
            .from("students")
            .update({
                archived_at: new Date().toISOString()
            })
            .eq("id", studentId)
            .eq("school_id", currentSchoolId);

        if (error) throw error;

        alert("Student archived successfully.");

        await loadStudents();

    } catch (error) {
        console.error(error);

        alert(
            "Unable to archive student: " +
            error.message
        );
    }
}


// ==========================================
// RESTORE STUDENT
// ==========================================

async function restoreStudent(studentId) {
    const student = students.find(
        item => item.id === studentId
    );

    if (!student) return;

    const confirmed = confirm(
        `Restore ${studentFullName(student)} ` +
        "to the active student list?"
    );

    if (!confirmed) return;

    try {
        const { error } = await db
            .from("students")
            .update({ archived_at: null })
            .eq("id", studentId)
            .eq("school_id", currentSchoolId);

        if (error) throw error;

        alert("Student restored successfully.");

        await loadStudents();

    } catch (error) {
        console.error(error);

        alert(
            "Unable to restore student: " +
            error.message
        );
    }
}


// ==========================================
// STUDENT PROFILE
// ==========================================

async function openProfile(studentId) {
    try {
        const student = students.find(
            item => item.id === studentId
        );

        if (!student) return;

        currentProfile = student;

        const fields = {
            profileStudentId: student.id,
            profileEnrollmentId: student.enrollment_id || "",
            profileAdmission: student.admission_number,
            profileFirstName: student.first_name,
            profileMiddleName: student.middle_name || "",
            profileLastName: student.last_name,
            profileGender: student.gender || "",
            profileDOB: student.date_of_birth || "",
            profileGuardian: student.guardian_name || "",
            profilePhone: student.guardian_phone || "",
            profileClass: student.class_id || "",
            profileSession: student.academic_session || "",
            profileTerm: student.term || "",
            profileAddress: student.home_address || ""
        };

        Object.entries(fields).forEach(([id, value]) => {
            if ($(id)) {
                $(id).value = value;
            }
        });

        clearPhotoPreview(
            "profilePassportPhoto",
            "profilePassportPreview"
        );

        await displayPassport(
            "profilePassportPreview",
            student.passport_url
        );

        if ($("profileTitle")) {
            $("profileTitle").textContent =
                "Student Profile - " +
                studentFullName(student);
        }

        message("profileMessage", "");

        setProfileMode(false);

        if ($("profileModal")) {
            $("profileModal").style.display = "block";
        }

    } catch (error) {
        console.error(error);

        alert(
            "Unable to open student profile: " +
            error.message
        );
    }
}


// ==========================================
// PROFILE EDIT MODE
// ==========================================

function setProfileMode(editing) {
    const form = $("profileForm");

    if (!form) return;

    form.querySelectorAll(
        "input, select, textarea"
    ).forEach(field => {
        if (
            field.id === "profileStudentId" ||
            field.id === "profileEnrollmentId" ||
            field.id === "profileAdmission"
        ) {
            return;
        }

        field.disabled = !editing;
    });

    if ($("editProfileButton")) {
        $("editProfileButton").style.display =
            editing ? "none" : "inline-block";
    }

    if ($("saveProfileButton")) {
        $("saveProfileButton").style.display =
            editing ? "inline-block" : "none";
    }

    if ($("cancelEditButton")) {
        $("cancelEditButton").style.display =
            editing ? "inline-block" : "none";
    }
}


// ==========================================
// SAVE PROFILE
// ==========================================

async function saveProfile(event) {
    event.preventDefault();

    if (!currentProfile || profileBusy) return;

    const button = $("saveProfileButton");

    try {
        profileBusy = true;

        if (button) {
            button.disabled = true;
            button.textContent = "Saving...";
        }

        const studentId = currentProfile.id;

        const file =
            $("profilePassportPhoto")?.files[0];

        if (file && !validatePhoto(file)) {
            throw new Error("Invalid passport photograph.");
        }

        const updated = {
            first_name: $("profileFirstName").value.trim(),
            middle_name:
                $("profileMiddleName").value.trim() || null,
            last_name: $("profileLastName").value.trim(),
            gender: $("profileGender").value || null,
            date_of_birth:
                $("profileDOB").value || null,
            guardian_name:
                $("profileGuardian").value.trim() || null,
            guardian_phone:
                $("profilePhone").value.trim() || null,
            home_address:
                $("profileAddress").value.trim() || null
        };

        if (!updated.first_name || !updated.last_name) {
            throw new Error(
                "First name and last name are required."
            );
        }

        const classId = $("profileClass").value;
        const session = $("profileSession").value.trim();
        const term = $("profileTerm").value;

        if (currentProfile.enrollment_id) {
            if (!classId || !session || !term) {
                throw new Error(
                    "Select a class, academic session and term."
                );
            }

            if (!classes.some(item => item.id === classId)) {
                throw new Error("Select a valid class.");
            }
        }

        const { error } = await db
            .from("students")
            .update(updated)
            .eq("id", studentId)
            .eq("school_id", currentSchoolId);

        if (error) throw error;

        if (file) {
            const path = await uploadPassport(
                file,
                studentId
            );

            const { error: photoError } = await db
                .from("students")
                .update({ passport_url: path })
                .eq("id", studentId)
                .eq("school_id", currentSchoolId);

            if (photoError) throw photoError;
        }

        if (currentProfile.enrollment_id) {
            const { error: enrollmentError } = await db
                .from("student_enrollments")
                .update({
                    class_id: classId,
                    academic_session: session,
                    term: term
                })
                .eq("id", currentProfile.enrollment_id)
                .eq("school_id", currentSchoolId);

            if (enrollmentError) throw enrollmentError;
        }

        await loadStudents();

        clearPhotoPreview(
            "profilePassportPhoto",
            "profilePassportPreview"
        );

        alert("Student profile updated successfully.");

        closeProfile();

    } catch (error) {
        console.error("Profile update error:", error);

        message(
            "profileMessage",
            error.message,
            true
        );

    } finally {
        profileBusy = false;

        if (button) {
            button.disabled = false;
            button.textContent = "Save Changes";
        }
    }
}


// ==========================================
// CLOSE PROFILE
// ==========================================

function closeProfile() {
    if ($("profileModal")) {
        $("profileModal").style.display = "none";
    }

    currentProfile = null;
}


// ==========================================
// LOGOUT
// ==========================================

async function logoutStudentManagement() {
    try {
        const { error } = await db.auth.signOut();

        if (error) throw error;

        window.location.href = "index.html";

    } catch (error) {
        alert("Unable to log out: " + error.message);
    }
}


// ==========================================
// START APPLICATION
// ==========================================

initializeStudents();
