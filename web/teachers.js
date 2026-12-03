// ==========================================
// SMART SCHOOL MANAGER
// TEACHER MANAGEMENT SYSTEM v2.0
// ==========================================

const db = window.supabase.createClient(
    window.SUPABASE_CONFIG.URL,
    window.SUPABASE_CONFIG.KEY
);

let currentSchoolId = null;
let teachers = [];
let showingArchived = false;
let savingTeacher = false;
let processingAction = false;

// ==========================================
// INITIALIZATION
// ==========================================

document.addEventListener("DOMContentLoaded", initializeTeachers);

async function initializeTeachers() {
    try {
        document.getElementById("teacherForm")
            .addEventListener("submit", saveTeacher);

        document.getElementById("cancelEditButton")
            .addEventListener("click", resetForm);

        document.getElementById("teacherSearch")
            .addEventListener("input", displayTeachers);

        document.getElementById("showArchivedButton")
            .addEventListener("click", toggleArchived);

        document.getElementById("teacherList")
            .addEventListener("click", handleTeacherAction);

        await verifyUser();

    } catch (error) {
        showMessage(
            "Initialization failed: " + error.message,
            true
        );
    }
}

// ==========================================
// MESSAGE HANDLING
// ==========================================

function showMessage(text, isError = false) {
    const element = document.getElementById("teacherMessage");

    element.textContent = text;

    element.className = "teacher-message";

    if (text) {
        element.classList.add(
            isError ? "teacher-error" : "teacher-success"
        );
    }
}

// ==========================================
// USER AUTHENTICATION
// ==========================================

async function verifyUser() {
    showMessage("Checking login...");

    const { data: authData, error: authError } =
        await db.auth.getUser();

    if (authError || !authData.user) {
        showMessage("Please log in first.", true);
        return;
    }

    const { data: membership, error } = await db
        .from("school_memberships")
        .select("school_id")
        .eq("user_id", authData.user.id)
        .eq("role", "school_admin")
        .limit(1)
        .maybeSingle();

    if (error) {
        showMessage(
            "Unable to verify school membership: " + error.message,
            true
        );
        return;
    }

    if (!membership) {
        showMessage(
            "School administrator membership not found.",
            true
        );
        return;
    }

    currentSchoolId = membership.school_id;

    await loadTeachers();

    if (currentSchoolId) {
        showMessage("Teacher management is ready.");
    }
}

// ==========================================
// LOAD ACTIVE TEACHERS
// ==========================================

async function loadTeachers() {
    try {
        const { data, error } = await db
            .from("teachers")
            .select("*")
            .eq("school_id", currentSchoolId)
            .is("archived_at", null)
            .order("created_at", { ascending: false });

        if (error) throw error;

        teachers = data || [];
        showingArchived = false;

        document.getElementById("showArchivedButton")
            .textContent = "View Archived Teachers";

        displayTeachers();

    } catch (error) {
        showMessage(
            "Unable to load teachers: " + error.message,
            true
        );
    }
}

// ==========================================
// LOAD ARCHIVED TEACHERS
// ==========================================

async function loadArchivedTeachers() {
    try {
        const { data, error } = await db
            .from("teachers")
            .select("*")
            .eq("school_id", currentSchoolId)
            .not("archived_at", "is", null)
            .order("archived_at", { ascending: false });

        if (error) throw error;

        teachers = data || [];

        displayTeachers();

    } catch (error) {
        showMessage(
            "Unable to load archived teachers: " + error.message,
            true
        );
    }
}

// ==========================================
// DISPLAY TEACHERS
// ==========================================

function displayTeachers() {
    const list = document.getElementById("teacherList");

    const search = document.getElementById("teacherSearch")
        .value.toLowerCase().trim();

    list.innerHTML = "";

    const filtered = teachers.filter(teacher => {

        const name = [
            teacher.first_name,
            teacher.middle_name,
            teacher.last_name
        ]
            .filter(Boolean)
            .join(" ");

        return (
            name.toLowerCase().includes(search) ||

            String(teacher.staff_number || "")
                .toLowerCase()
                .includes(search) ||

            String(teacher.phone || "")
                .toLowerCase()
                .includes(search) ||

            String(teacher.qualification || "")
                .toLowerCase()
                .includes(search) ||

            String(teacher.email || "")
                .toLowerCase()
                .includes(search)
        );
    });

    if (filtered.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");

        cell.colSpan = 7;

        cell.textContent = showingArchived
            ? "No archived teachers found."
            : "No teachers registered yet.";

        row.appendChild(cell);
        list.appendChild(row);

    } else {

        filtered.forEach((teacher, index) => {

            const row = document.createElement("tr");

            const fullName = [
                teacher.first_name,
                teacher.middle_name,
                teacher.last_name
            ]
                .filter(Boolean)
                .join(" ");

            const values = [
                index + 1,
                teacher.staff_number || "-",
                fullName,
                teacher.gender || "-",
                teacher.phone || "-",
                teacher.qualification || "-"
            ];

            values.forEach(value => {

                const cell = document.createElement("td");

                cell.textContent = value;

                row.appendChild(cell);
            });

            const actionCell = document.createElement("td");

            if (showingArchived) {

                const restoreButton = document.createElement("button");

                restoreButton.type = "button";
                restoreButton.className = "teacher-button";
                restoreButton.textContent = "Restore";
                restoreButton.dataset.action = "restore";
                restoreButton.dataset.id = teacher.id;

                actionCell.appendChild(restoreButton);

            } else {

                const editButton = document.createElement("button");

                editButton.type = "button";
                editButton.className = "teacher-button";
                editButton.textContent = "Edit";
                editButton.dataset.action = "edit";
                editButton.dataset.id = teacher.id;

                const archiveButton = document.createElement("button");

                archiveButton.type = "button";
                archiveButton.className =
                    "teacher-button archive-button";

                archiveButton.textContent = "Archive";
                archiveButton.dataset.action = "archive";
                archiveButton.dataset.id = teacher.id;

                actionCell.appendChild(editButton);
                actionCell.appendChild(archiveButton);
            }

            row.appendChild(actionCell);

            list.appendChild(row);
        });
    }

    document.getElementById("teacherSummary").textContent =
        (showingArchived
            ? "Archived Teachers: "
            : "Total Teachers: ") + filtered.length;
}

// ==========================================
// CHECK DUPLICATE STAFF NUMBER
// ==========================================

async function checkStaffNumber(staffNumber, excludeId = null) {

    const { data, error } = await db
        .from("teachers")
        .select("id, staff_number")
        .eq("school_id", currentSchoolId);

    if (error) throw error;

    const duplicate = (data || []).some(teacher => {

        const sameNumber =
            String(teacher.staff_number || "")
                .trim()
                .toLowerCase() ===
            staffNumber.trim().toLowerCase();

        const differentTeacher = teacher.id !== excludeId;

        return sameNumber && differentTeacher;
    });

    return duplicate;
}

// ==========================================
// REGISTER AND UPDATE TEACHER
// ==========================================

async function saveTeacher(event) {
    event.preventDefault();

    if (savingTeacher) return;

    if (!currentSchoolId) {
        showMessage(
            "School information is not available.",
            true
        );
        return;
    }

    const teacherId =
        document.getElementById("teacherId").value;

    const teacherData = {

        school_id: currentSchoolId,

        staff_number:
            document.getElementById("staffNumber")
                .value.trim(),

        first_name:
            document.getElementById("firstName")
                .value.trim(),

        middle_name:
            document.getElementById("middleName")
                .value.trim() || null,

        last_name:
            document.getElementById("lastName")
                .value.trim(),

        gender:
            document.getElementById("gender")
                .value || null,

        phone:
            document.getElementById("phone")
                .value.trim() || null,

        email:
            document.getElementById("email")
                .value.trim() || null,

        qualification:
            document.getElementById("qualification")
                .value.trim() || null,

        employment_date:
            document.getElementById("employmentDate")
                .value || null,

        home_address:
            document.getElementById("homeAddress")
                .value.trim() || null
    };

    if (
        !teacherData.staff_number ||
        !teacherData.first_name ||
        !teacherData.last_name
    ) {
        showMessage(
            "Staff Number, First Name and Last Name are required.",
            true
        );
        return;
    }

    const saveButton =
        document.getElementById("saveTeacherButton");

    savingTeacher = true;
    saveButton.disabled = true;

    try {

        showMessage("Checking staff number...");

        const duplicate = await checkStaffNumber(
            teacherData.staff_number,
            teacherId || null
        );

        if (duplicate) {
            showMessage(
                "This staff number is already registered in your school.",
                true
            );
            return;
        }

        showMessage("Saving teacher information...");

        let result;

        if (teacherId) {

            result = await db
                .from("teachers")
                .update(teacherData)
                .eq("id", teacherId)
                .eq("school_id", currentSchoolId);

        } else {

            result = await db
                .from("teachers")
                .insert([teacherData]);
        }

        if (result.error) throw result.error;

        showMessage(
            teacherId
                ? "Teacher information updated successfully!"
                : "Teacher registered successfully!"
        );

        resetForm();

        await loadTeachers();

    } catch (error) {

        showMessage(
            "Unable to save teacher: " + error.message,
            true
        );

    } finally {

        savingTeacher = false;
        saveButton.disabled = false;
    }
}

// ==========================================
// HANDLE TEACHER ACTIONS
// ==========================================

async function handleTeacherAction(event) {

    const button = event.target.closest("button[data-action]");

    if (!button || processingAction) return;

    const teacherId = button.dataset.id;
    const action = button.dataset.action;

    const teacher = teachers.find(
        item => String(item.id) === String(teacherId)
    );

    if (!teacher) return;

    if (action === "edit") {
        editTeacher(teacher);
        return;
    }

    processingAction = true;
    button.disabled = true;

    try {

        if (action === "archive") {
            await archiveTeacher(teacher);
        }

        if (action === "restore") {
            await restoreTeacher(teacher);
        }

    } finally {

        processingAction = false;
    }
}

// ==========================================
// EDIT TEACHER
// ==========================================

function editTeacher(teacher) {

    document.getElementById("teacherId").value =
        teacher.id;

    document.getElementById("staffNumber").value =
        teacher.staff_number || "";

    document.getElementById("firstName").value =
        teacher.first_name || "";

    document.getElementById("middleName").value =
        teacher.middle_name || "";

    document.getElementById("lastName").value =
        teacher.last_name || "";

    document.getElementById("gender").value =
        teacher.gender || "";

    document.getElementById("phone").value =
        teacher.phone || "";

    document.getElementById("email").value =
        teacher.email || "";

    document.getElementById("qualification").value =
        teacher.qualification || "";

    document.getElementById("employmentDate").value =
        teacher.employment_date || "";

    document.getElementById("homeAddress").value =
        teacher.home_address || "";

    document.getElementById("formTitle").textContent =
        "Edit Teacher";

    document.getElementById("saveTeacherButton").textContent =
        "Update Teacher";

    document.getElementById("cancelEditButton").hidden =
        false;

    showMessage(
        "Editing " + teacher.first_name + "'s profile."
    );

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}

// ==========================================
// ARCHIVE TEACHER
// ==========================================

async function archiveTeacher(teacher) {

    const confirmed = confirm(
        "Archive " +
        teacher.first_name + " " +
        teacher.last_name + "?"
    );

    if (!confirmed) return;

    try {

        const { error } = await db
            .from("teachers")
            .update({
                archived_at: new Date().toISOString()
            })
            .eq("id", teacher.id)
            .eq("school_id", currentSchoolId);

        if (error) throw error;

        showMessage("Teacher archived successfully.");

        await loadTeachers();

    } catch (error) {

        showMessage(
            "Unable to archive teacher: " + error.message,
            true
        );
    }
}

// ==========================================
// RESTORE TEACHER
// ==========================================

async function restoreTeacher(teacher) {

    const confirmed = confirm(
        "Restore " +
        teacher.first_name + " " +
        teacher.last_name + "?"
    );

    if (!confirmed) return;

    try {

        const { error } = await db
            .from("teachers")
            .update({
                archived_at: null
            })
            .eq("id", teacher.id)
            .eq("school_id", currentSchoolId);

        if (error) throw error;

        showMessage("Teacher restored successfully.");

        await loadArchivedTeachers();

    } catch (error) {

        showMessage(
            "Unable to restore teacher: " + error.message,
            true
        );
    }
}

// ==========================================
// SWITCH ACTIVE / ARCHIVED TEACHERS
// ==========================================

async function toggleArchived() {

    if (!currentSchoolId) return;

    if (showingArchived) {

        await loadTeachers();

    } else {

        showingArchived = true;

        document.getElementById("showArchivedButton")
            .textContent = "View Active Teachers";

        await loadArchivedTeachers();
    }
}

// ==========================================
// RESET REGISTRATION FORM
// ==========================================

function resetForm() {

    document.getElementById("teacherForm").reset();

    document.getElementById("teacherId").value = "";

    document.getElementById("formTitle").textContent =
        "Register Teacher";

    document.getElementById("saveTeacherButton").textContent =
        "Register Teacher";

    document.getElementById("cancelEditButton").hidden =
        true;
}
