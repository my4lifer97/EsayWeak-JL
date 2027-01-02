namespace BarberSaas.Api.Services;

// The day-before reminder's "are you coming?", answered with a button in the app
// (CronController asks, CustomerAppointmentsController records). Kept in Appointment.AttendanceStatus;
// a moved appointment clears it, so an old answer never stands for the new time (QA run 5).
public static class AttendanceQuestion
{
    public const string Asked = "ASKED";
    public const string Confirmed = "CONFIRMED";
}
